const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));

const rooms = new Map();
const COLORS = ["red", "yellow", "green", "blue", "orange", "purple"];
const MAX_CARDS = 30;

function makeDeck(playerCount = 4) {
  const deck = [];
  for (const color of COLORS) {
    for (let n = 1; n <= 7; n++) {
      deck.push({ color, value: String(n) });
    }
    for (const value of ["skip", "reverse", "draw2"]) {
      deck.push({ color, value }, { color, value });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ color: "wild", value: "wild" });
    deck.push({ color: "wild", value: "wild4" });
  }
  const specials = [
    ["draw6", 1],
    ["draw8", 1],
    ["draw10", 1],
    ["draw12", 1],
    ["draw15", 1],
    ["dump", 2],
    ["trade", 2],
    ["shield", 2],
    ["extraturn", 2],
    ["sync", 1],
    ["reflect", 2],
    ["steal", 2],
    ["lock", 2],
    ["toilet", 2],
    ["reload", 3] // Nạp đạn
  ];
  if (playerCount >= 3) specials.push(["chain", 2]);
  for (const [value, count] of specials) {
    for (let i = 0; i < count; i++) deck.push({ color: "wild", value });
  }
  return shuffle(deck);
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function roomCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

function createRoom(socket, name) {
  let code;
  do {
    code = roomCode();
  } while (rooms.has(code));
  const room = {
    code,
    players: [newPlayer(socket.id, name)],
    deck: [],
    discard: [],
    current: 0,
    direction: 1,
    activeColor: null,
    started: false,
    winner: null,
    message: "Đang chờ người chơi...",
    pendingDraw: 0,
    pendingDrawType: null,
    unoTimer: null,
    unoTargetId: null,
    chains: []
  };
  rooms.set(code, room);
  socket.join(code);
  return room;
}

function newPlayer(id, name) {
  return {
    id,
    name,
    hand: [],
    saidUno: false,
    shieldTurns: 0,
    lockTurns: 0,
    eliminated: false,
    shots: 0,
    mustShoot: false // after reload: only shoot this turn
  };
}

function drawCards(room, player, count = 1) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    if (!room.deck.length) {
      if (room.discard.length <= 1) break;
      const top = room.discard.pop();
      room.deck = shuffle(room.discard);
      room.discard = [top];
    }
    if (room.deck.length) {
      const c = room.deck.pop();
      player.hand.push(c);
      drawn.push(c);
    }
  }
  player.saidUno = false;
  return drawn;
}

function alivePlayers(room) {
  return room.players.filter((p) => !p.eliminated);
}

function checkElimination(room, player) {
  if (player.eliminated) return false;
  if (player.hand.length <= MAX_CARDS) return false;
  eliminatePlayer(room, player, `> ${MAX_CARDS} lá`);
  return true;
}

function eliminatePlayer(room, player, reason) {
  if (player.eliminated) return;
  player.eliminated = true;
  player.hand = [];
  player.saidUno = false;
  player.shieldTurns = 0;
  player.lockTurns = 0;
  player.mustShoot = false;
  room.chains = room.chains.filter(
    (c) => c.aId !== player.id && c.bId !== player.id
  );
  room.message = `💀 ${player.name} bị LOẠI (${reason}). Vẫn có thể xem.`;

  if (room.players[room.current]?.id === player.id) {
    nextIndex(room, 1);
  }

  const alive = alivePlayers(room);
  if (alive.length === 1) {
    room.winner = alive[0].id;
    room.pendingDraw = 0;
    room.pendingDrawType = null;
    room.message = `💀 ${player.name} bị loại. ${alive[0].name} chiến thắng!`;
  } else if (alive.length === 0) {
    room.started = false;
    room.winner = null;
    room.message = "Tất cả đã bị loại.";
  }
}

function nextIndex(room, steps = 1) {
  const n = room.players.length;
  if (n === 0) return;
  let left = Math.abs(steps) * n + 4;
  let moved = 0;
  const dir = room.direction * (steps >= 0 ? 1 : -1);
  const need = Math.abs(steps);
  while (moved < need && left-- > 0) {
    room.current = (room.current + dir + n) % n;
    if (!room.players[room.current].eliminated) moved++;
  }
}

function clearUnoTimer(room) {
  if (room.unoTimer) {
    clearTimeout(room.unoTimer);
    room.unoTimer = null;
    room.unoTargetId = null;
  }
}

function startUnoWindow(room, player) {
  clearUnoTimer(room);
  room.unoTargetId = player.id;
  room.unoTimer = setTimeout(() => {
    if (!room.started || room.winner) return;
    const p = room.players.find((x) => x.id === player.id);
    if (p && !p.eliminated && p.hand.length === 1 && !p.saidUno) {
      const r = applyDrawPenalty(room, p, 2);
      room.message =
        `${p.name} quên bấm UNO! Bị phạt +2 lá.` + (r.note || "");
      checkElimination(room, p);
      sendRoom(room);
    }
    room.unoTimer = null;
    room.unoTargetId = null;
  }, 6000);
}

function applyDrawPenalty(room, player, amount) {
  if (player.eliminated) return { amount: 0, note: "" };
  if (player.shieldTurns > 0) {
    player.shieldTurns = 0;
    return { amount: 0, note: ` ${player.name} dùng Khiên, né +${amount}!` };
  }
  let finalAmt = amount;
  if (player.lockTurns > 0) finalAmt = amount * 2;
  drawCards(room, player, finalAmt);

  let note = "";
  if (player.lockTurns > 0) note += ` (Khoá x2 → +${finalAmt})`;

  for (const link of [...room.chains]) {
    if (link.roundsLeft <= 0) continue;
    let partnerId = null;
    if (link.aId === player.id) partnerId = link.bId;
    else if (link.bId === player.id) partnerId = link.aId;
    if (!partnerId) continue;
    const partner = room.players.find((p) => p.id === partnerId);
    if (!partner || partner.eliminated) continue;
    if (partner.shieldTurns > 0) {
      partner.shieldTurns = 0;
      note += ` | Xích: ${partner.name} dùng Khiên né!`;
      continue;
    }
    let pAmt = amount;
    if (partner.lockTurns > 0) pAmt = amount * 2;
    drawCards(room, partner, pAmt);
    note += ` | Xích: ${partner.name} +${pAmt}`;
    checkElimination(room, partner);
  }
  return { amount: finalAmt, note };
}

function tickStatus(room) {
  room.chains = room.chains
    .map((c) => ({ ...c, roundsLeft: c.roundsLeft - 1 }))
    .filter((c) => c.roundsLeft > 0);
  room.players.forEach((p) => {
    if (p.shieldTurns > 0) p.shieldTurns -= 1;
    if (p.lockTurns > 0) p.lockTurns -= 1;
  });
}

function publicState(room) {
  return {
    code: room.code,
    started: room.started,
    winner: room.winner,
    currentPlayerId: room.players[room.current]?.id || null,
    direction: room.direction,
    topCard: room.discard.at(-1) || null,
    activeColor: room.activeColor,
    deckCount: room.deck.length,
    message: room.message,
    pendingDraw: room.pendingDraw,
    pendingDrawType: room.pendingDrawType,
    chains: room.chains.map((c) => ({
      aId: c.aId,
      bId: c.bId,
      roundsLeft: c.roundsLeft
    })),
    players: room.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      count: p.hand.length,
      isTurn: room.started && i === room.current && !p.eliminated,
      saidUno: p.saidUno,
      shieldTurns: p.shieldTurns,
      lockTurns: p.lockTurns,
      eliminated: !!p.eliminated,
      shots: p.shots,
      mustShoot: !!p.mustShoot
    }))
  };
}

function sendRoom(room) {
  for (const p of room.players) {
    io.to(p.id).emit("state", {
      ...publicState(room),
      myId: p.id,
      hand: p.eliminated ? [] : p.hand
    });
  }
}

function startGame(room) {
  if (room.players.length < 2) return false;
  clearUnoTimer(room);
  room.deck = makeDeck(room.players.length);
  room.discard = [];
  room.players.forEach((p) => {
    p.hand = [];
    p.saidUno = false;
    p.shieldTurns = 0;
    p.lockTurns = 0;
    p.eliminated = false;
    p.shots = 0;
    p.mustShoot = false;
  });
  room.current = 0;
  room.direction = 1;
  room.winner = null;
  room.pendingDraw = 0;
  room.pendingDrawType = null;
  room.chains = [];
  for (let i = 0; i < 7; i++) room.players.forEach((p) => drawCards(room, p));
  let first;
  do {
    first = room.deck.pop();
  } while (
    first &&
    (first.color === "wild" ||
      ["skip", "reverse", "draw2"].includes(first.value))
  );
  if (!first) first = { color: "red", value: "1" };
  room.discard.push(first);
  room.activeColor = first.color;
  room.started = true;
  room.message = "Trận đấu bắt đầu! Mỗi người có khẩu súng.";
  return true;
}

function isDrawValue(v) {
  return [
    "draw2",
    "wild4",
    "draw6",
    "draw8",
    "draw10",
    "draw12",
    "draw15"
  ].includes(v);
}

function drawAmount(v) {
  const map = {
    draw2: 2,
    wild4: 4,
    draw6: 6,
    draw8: 8,
    draw10: 10,
    draw12: 12,
    draw15: 15
  };
  return map[v] || 0;
}

function validPlay(card, room, player) {
  if (player.mustShoot) return false; // chỉ được bắn
  if (room.pendingDraw > 0) {
    if (isDrawValue(card.value)) return true;
    if (card.value === "reflect") return true;
    if (card.value === "shield") return true;
    return false;
  }
  const top = room.discard.at(-1);
  if (!top) return true;
  return (
    card.color === "wild" ||
    card.color === room.activeColor ||
    card.value === top.value
  );
}

function checkWin(room, player) {
  if (player.eliminated) return false;
  if (player.hand.length === 0) {
    clearUnoTimer(room);
    room.winner = player.id;
    room.pendingDraw = 0;
    room.pendingDrawType = null;
    room.message = `${player.name} đã chiến thắng!`;
    return true;
  }
  if (player.hand.length === 1) {
    player.saidUno = false;
    startUnoWindow(room, player);
  } else {
    player.saidUno = false;
  }
  return false;
}

function playCard(
  room,
  player,
  cardIndex,
  chosenColor,
  targetId,
  targetIds,
  tradeIndex
) {
  if (!room.started || room.winner) return "Trận đấu chưa sẵn sàng.";
  if (player.eliminated) return "Bạn đã bị loại, chỉ có thể xem.";
  if (player.mustShoot) return "Lượt Nạp Đạn: bạn chỉ được BẮN.";
  if (room.players[room.current]?.id !== player.id)
    return "Chưa đến lượt của bạn.";
  if (
    !Number.isInteger(cardIndex) ||
    cardIndex < 0 ||
    cardIndex >= player.hand.length
  )
    return "Lá bài không hợp lệ.";

  const card = player.hand[cardIndex];
  if (!validPlay(card, room, player)) return "Bạn không thể đánh lá này.";

  const isWildCard = card.color === "wild";
  if (isWildCard && !COLORS.includes(chosenColor)) return "Hãy chọn màu.";

  if (card.value === "chain") {
    if (room.players.length < 3)
      return "Xích chỉ dùng khi từ 3 người trở lên.";
    if (!Array.isArray(targetIds) || targetIds.length !== 2)
      return "Hãy chọn đúng 2 người để xích.";
    if (targetIds[0] === targetIds[1]) return "Chọn 2 người khác nhau.";
    if (!targetIds.every((id) => room.players.some((p) => p.id === id && !p.eliminated)))
      return "Người chơi không hợp lệ.";
  }
  if (card.value === "trade") {
    if (!targetId) return "Hãy chọn người để đổi bài.";
    const target = room.players.find((p) => p.id === targetId && !p.eliminated);
    if (!target) return "Người chơi không hợp lệ.";
    if (
      !Number.isInteger(tradeIndex) ||
      tradeIndex < 0 ||
      tradeIndex >= target.hand.length
    )
      return "Chọn lá bài hợp lệ của đối phương.";
  }
  if (card.value === "reflect") {
    if (room.pendingDraw <= 0) return "Không có hình phạt để phản chiếu.";
    if (!targetId) return "Hãy chọn người nhận phản chiếu.";
    if (targetId === player.id) return "Không thể phản vào chính mình.";
  }
  if (["steal", "lock", "toilet"].includes(card.value)) {
    if (!targetId) return "Hãy chọn người chơi.";
    if (targetId === player.id) return "Không thể chọn chính mình.";
    if (!room.players.some((p) => p.id === targetId && !p.eliminated))
      return "Người chơi không hợp lệ.";
  }

  player.hand.splice(cardIndex, 1);
  room.discard.push(card);
  if (isWildCard) room.activeColor = chosenColor;
  else room.activeColor = card.color;

  if (checkWin(room, player)) return null;

  if (isDrawValue(card.value)) {
    const amt = drawAmount(card.value);
    room.pendingDraw += amt;
    room.pendingDrawType = card.value;
    room.message = `${player.name} đánh +${amt} (tổng phạt: ${room.pendingDraw}).`;
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "reflect") {
    const amt = room.pendingDraw;
    room.pendingDraw = 0;
    room.pendingDrawType = null;
    const target = room.players.find((p) => p.id === targetId);
    const r = applyDrawPenalty(room, target, amt);
    room.message =
      `${player.name} Phản chiếu +${amt} sang ${target.name}!` + (r.note || "");
    checkElimination(room, target);
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "shield") {
    player.shieldTurns = 2;
    room.message = `${player.name} kích hoạt Khiên (2 lượt)!`;
    if (room.pendingDraw > 0) {
      const amt = room.pendingDraw;
      room.pendingDraw = 0;
      room.pendingDrawType = null;
      const r = applyDrawPenalty(room, player, amt);
      room.message += r.note || "";
      checkElimination(room, player);
    }
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "chain") {
    room.chains.push({
      aId: targetIds[0],
      bId: targetIds[1],
      roundsLeft: 3
    });
    const n1 = room.players.find((p) => p.id === targetIds[0])?.name;
    const n2 = room.players.find((p) => p.id === targetIds[1])?.name;
    room.message = `${player.name} XÍCH ${n1} ↔ ${n2} trong 3 vòng!`;
    nextIndex(room, 1);
    room.players.forEach((p) => {
      if (p.shieldTurns > 0) p.shieldTurns -= 1;
      if (p.lockTurns > 0) p.lockTurns -= 1;
    });
    return null;
  }

  if (card.value === "dump") {
    const kept = [];
    let removed = 0;
    for (const c of player.hand) {
      if (c.color === chosenColor) {
        room.discard.push(c);
        removed++;
      } else kept.push(c);
    }
    player.hand = kept;
    if (checkWin(room, player)) {
      room.message = `${player.name} thắng nhờ Xả bài!`;
      return null;
    }
    room.message = `${player.name} xả ${removed} lá màu ${chosenColor}.`;
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "trade") {
    const target = room.players.find((p) => p.id === targetId);
    const taken = target.hand.splice(tradeIndex, 1)[0];
    if (player.hand.length > 0) {
      const ri = Math.floor(Math.random() * player.hand.length);
      const given = player.hand.splice(ri, 1)[0];
      target.hand.push(given);
    }
    player.hand.push(taken);
    player.saidUno = false;
    target.saidUno = false;
    room.message = `${player.name} đổi 1 lá với ${target.name}!`;
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "extraturn") {
    room.message = `${player.name} được thêm 1 lượt!`;
    tickStatus(room);
    return null;
  }

  if (card.value === "sync") {
    room.players.forEach((p) => {
      if (p.eliminated) return;
      while (p.hand.length) room.discard.push(p.hand.pop());
      p.saidUno = false;
      p.shieldTurns = 0;
      p.lockTurns = 0;
    });
    room.players.forEach((p) => {
      if (!p.eliminated) drawCards(room, p, 5);
    });
    room.players.forEach((p) => {
      if (!p.eliminated) checkElimination(room, p);
    });
    room.message = `${player.name} Đồng bộ! Mọi người rút 5 lá mới.`;
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "steal") {
    const target = room.players.find((p) => p.id === targetId);
    const wIdx = target.hand.findIndex((c) => c.color === "wild");
    if (wIdx === -1) {
      room.message = `${player.name} Trộm ${target.name} nhưng họ không có Wild! Vô hiệu.`;
    } else {
      const stolen = target.hand.splice(wIdx, 1)[0];
      player.hand.push(stolen);
      target.saidUno = false;
      room.message = `${player.name} Trộm 1 lá Wild từ ${target.name}!`;
    }
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "lock") {
    const target = room.players.find((p) => p.id === targetId);
    target.lockTurns = 4;
    room.message = `${player.name} Khoá ${target.name}! Bị cộng x2 trong 4 lượt.`;
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  if (card.value === "toilet") {
    const target = room.players.find((p) => p.id === targetId);
    let removed = 0;
    const kept = [];
    for (const c of target.hand) {
      if (c.color === "wild") {
        room.discard.push(c);
        removed++;
      } else kept.push(c);
    }
    target.hand = kept;
    target.saidUno = false;
    room.message =
      removed > 0
        ? `${player.name} Bồn cầu: ${target.name} mất ${removed} lá Wild!`
        : `${player.name} Bồn cầu lên ${target.name} nhưng họ không có Wild.`;
    nextIndex(room, 1);
    tickStatus(room);
    return null;
  }

  // Nạp Đạn: +1 shot, extra turn, must only shoot
  if (card.value === "reload") {
    player.shots += 1;
    player.mustShoot = true;
    room.message = `${player.name} NẠP ĐẠN! (+1 bắn, lượt này chỉ được bắn)`;
    tickStatus(room);
    // do NOT advance turn — same player must shoot
    return null;
  }

  if (card.value === "reverse") {
    room.direction *= -1;
    if (alivePlayers(room).length === 2) nextIndex(room, 2);
    else nextIndex(room, 1);
    room.message = `${player.name} đảo chiều.`;
  } else if (card.value === "skip") {
    nextIndex(room, 2);
    room.message = `${player.name} bỏ lượt người kế.`;
  } else if (card.value === "wild") {
    nextIndex(room, 1);
    room.message = `${player.name} đổi màu.`;
  } else {
    nextIndex(room, 1);
    room.message = `${player.name} đánh ${card.value}.`;
  }
  tickStatus(room);
  return null;
}

io.on("connection", (socket) => {
  socket.on("createRoom", ({ name }) => {
    name = String(name || "Người chơi").trim().slice(0, 16) || "Người chơi";
    const room = createRoom(socket, name);
    socket.emit("joined", { code: room.code });
    sendRoom(room);
  });

  socket.on("joinRoom", ({ code, name }) => {
    code = String(code || "").trim().toUpperCase();
    name = String(name || "Người chơi").trim().slice(0, 16) || "Người chơi";
    const room = rooms.get(code);
    if (!room) return socket.emit("errorMessage", "Không tìm thấy phòng.");
    if (room.started) return socket.emit("errorMessage", "Ván chơi đã bắt đầu.");
    if (room.players.length >= 8)
      return socket.emit("errorMessage", "Phòng đã đủ 8 người.");
    if (room.players.some((p) => p.id === socket.id)) return;
    room.players.push(newPlayer(socket.id, name));
    socket.join(code);
    socket.emit("joined", { code });
    room.message = `${name} đã tham gia phòng.`;
    sendRoom(room);
  });

  socket.on("startGame", ({ code }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return;
    if (room.players[0].id !== socket.id)
      return socket.emit("errorMessage", "Chỉ chủ phòng mới được bắt đầu.");
    if (!startGame(room))
      return socket.emit("errorMessage", "Cần ít nhất 2 người để bắt đầu.");
    sendRoom(room);
  });

  socket.on(
    "playCard",
    ({ code, cardIndex, color, targetId, targetIds, tradeIndex }) => {
      const room = rooms.get(String(code || "").toUpperCase());
      if (!room) return;
      const player = room.players.find((p) => p.id === socket.id);
      if (!player) return;
      const error = playCard(
        room,
        player,
        cardIndex,
        color,
        targetId,
        targetIds,
        tradeIndex
      );
      if (error) socket.emit("errorMessage", error);
      sendRoom(room);
    }
  );

  socket.on("drawCard", ({ code }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || !room.started || room.winner) return;
    const player = room.players[room.current];
    if (player?.id !== socket.id)
      return socket.emit("errorMessage", "Chưa đến lượt của bạn.");
    if (player.eliminated)
      return socket.emit("errorMessage", "Bạn đã bị loại.");
    if (player.mustShoot)
      return socket.emit("errorMessage", "Lượt Nạp Đạn: bạn chỉ được BẮN.");

    if (room.pendingDraw > 0) {
      const amt = room.pendingDraw;
      room.pendingDraw = 0;
      room.pendingDrawType = null;
      const r = applyDrawPenalty(room, player, amt);
      if (r.amount > 0) {
        room.message =
          `${player.name} phải rút ${r.amount} lá!` + (r.note || "");
      } else {
        room.message = `${player.name} né phạt.` + (r.note || "");
      }
      checkElimination(room, player);
      nextIndex(room, 1);
      tickStatus(room);
      sendRoom(room);
      return;
    }

    drawCards(room, player, 1);
    room.message = `${player.name} đã rút một lá.`;
    checkElimination(room, player);
    nextIndex(room, 1);
    tickStatus(room);
    sendRoom(room);
  });

  // Bỏ 3 Wild → +1 shot
  socket.on("loadAmmo", ({ code }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || !room.started || room.winner) return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player || player.eliminated) return;
    if (room.players[room.current]?.id !== player.id)
      return socket.emit("errorMessage", "Chỉ nạp đạn trong lượt của bạn.");
    if (player.mustShoot)
      return socket.emit("errorMessage", "Lượt này chỉ được bắn.");

    const wildIdx = [];
    player.hand.forEach((c, i) => {
      if (c.color === "wild") wildIdx.push(i);
    });
    if (wildIdx.length < 3)
      return socket.emit("errorMessage", "Cần 3 lá Wild để nạp 1 viên.");

    // remove 3 wilds from the end of list to keep indices stable
    const toRemove = wildIdx.slice(-3).sort((a, b) => b - a);
    for (const i of toRemove) {
      const [c] = player.hand.splice(i, 1);
      room.discard.push(c);
    }
    player.shots += 1;
    room.message = `${player.name} nạp đạn bằng 3 Wild! (Súng: ${player.shots})`;
    if (checkWin(room, player)) {
      sendRoom(room);
      return;
    }
    sendRoom(room);
  });

  // Bắn: 1/6 loại
  socket.on("shoot", ({ code, targetId }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || !room.started || room.winner) return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player || player.eliminated) return;
    if (room.players[room.current]?.id !== player.id)
      return socket.emit("errorMessage", "Chỉ bắn trong lượt của bạn.");
    if (player.shots < 1)
      return socket.emit("errorMessage", "Hết đạn! Nạp bằng 3 Wild hoặc lá Nạp Đạn.");
    if (!targetId || targetId === player.id)
      return socket.emit("errorMessage", "Chọn mục tiêu hợp lệ.");
    const target = room.players.find((p) => p.id === targetId && !p.eliminated);
    if (!target) return socket.emit("errorMessage", "Mục tiêu không hợp lệ.");

    player.shots -= 1;
    const roll = Math.floor(Math.random() * 6); // 0..5, kill on 0
    const hit = roll === 0;

    // animation event to all
    io.to(room.code).emit("shootAnim", {
      fromId: player.id,
      fromName: player.name,
      toId: target.id,
      toName: target.name,
      hit,
      roll: roll + 1
    });

    if (hit) {
      eliminatePlayer(room, target, `trúng đạn từ ${player.name}`);
      room.message = `TRÚNG`;
    } else {
      room.message = `TRƯỢT`;
    }

    // mustShoot turn ends after shoot
    if (player.mustShoot) {
      player.mustShoot = false;
      nextIndex(room, 1);
      tickStatus(room);
    }
    // normal shoot does NOT end the turn (user: vẫn có thể đánh lá hoặc bốc)

    sendRoom(room);
  });

  socket.on("sayUno", ({ code }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || !room.started) return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player || player.eliminated) return;
    if (player.hand.length !== 1)
      return socket.emit("errorMessage", "Bạn chỉ được hô UNO khi còn 1 lá!");
    player.saidUno = true;
    clearUnoTimer(room);
    room.message = `${player.name} hô UNO!`;
    sendRoom(room);
  });

  socket.on("callUno", ({ code, targetId }) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || !room.started) return;
    const target = room.players.find((p) => p.id === targetId);
    if (!target || target.eliminated || target.hand.length !== 1 || target.saidUno)
      return;
    const r = applyDrawPenalty(room, target, 2);
    clearUnoTimer(room);
    room.message =
      `${target.name} bị bắt vì quên UNO! +2 lá.` + (r.note || "");
    checkElimination(room, target);
    sendRoom(room);
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      const index = room.players.findIndex((p) => p.id === socket.id);
      if (index === -1) continue;
      const [gone] = room.players.splice(index, 1);
      if (!room.players.length) {
        clearUnoTimer(room);
        rooms.delete(code);
      } else {
        if (room.current >= room.players.length) room.current = 0;
        if (room.started && index <= room.current) {
          // keep valid current on alive player
          if (room.players[room.current]?.eliminated) nextIndex(room, 1);
        }
        room.chains = room.chains.filter(
          (c) => c.aId !== gone.id && c.bId !== gone.id
        );
        if (room.started && alivePlayers(room).length < 2) {
          clearUnoTimer(room);
          if (alivePlayers(room).length === 1) {
            room.winner = alivePlayers(room)[0].id;
            room.message = `${alivePlayers(room)[0].name} chiến thắng!`;
          } else {
            room.started = false;
            room.winner = null;
            room.pendingDraw = 0;
            room.message = "Không đủ người chơi. Ván đấu đã dừng.";
          }
        } else {
          room.message = `${gone.name} đã rời phòng.`;
        }
        sendRoom(room);
      }
    }
  });
});

server.listen(PORT, () =>
  console.log(`UNO PREPARING FOR DEATH tại http://localhost:${PORT}`)
);
