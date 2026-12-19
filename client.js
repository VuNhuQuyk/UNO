(() => {
  const socket = io();

  const lobby = document.getElementById("lobby");
  const game = document.getElementById("game");
  const nameInput = document.getElementById("nameInput");
  const codeInput = document.getElementById("codeInput");
  const createBtn = document.getElementById("createBtn");
  const joinBtn = document.getElementById("joinBtn");
  const lobbyError = document.getElementById("lobbyError");
  const roomCodeDisplay = document.getElementById("roomCodeDisplay");
  const statusMsg = document.getElementById("statusMsg");
  const deckCount = document.getElementById("deckCount");
  const directionBadge = document.getElementById("directionBadge");
  const shotsBadge = document.getElementById("shotsBadge");
  const playersStrip = document.getElementById("playersStrip");
  const topCardEl = document.getElementById("topCard");
  const activeColorEl = document.getElementById("activeColor");
  const handEl = document.getElementById("hand");
  const unoBtn = document.getElementById("unoBtn");
  const drawBtn = document.getElementById("drawBtn");
  const loadAmmoBtn = document.getElementById("loadAmmoBtn");
  const shootBtn = document.getElementById("shootBtn");
  const startPanel = document.getElementById("startPanel");
  const startBtn = document.getElementById("startBtn");
  const winnerOverlay = document.getElementById("winnerOverlay");
  const winnerText = document.getElementById("winnerText");
  const backLobbyBtn = document.getElementById("backLobbyBtn");
  const pickerModal = document.getElementById("pickerModal");
  const pickerTitle = document.getElementById("pickerTitle");
  const colorChoices = document.getElementById("colorChoices");
  const targetChoices = document.getElementById("targetChoices");
  const tradeHint = document.getElementById("tradeHint");
  const cancelPicker = document.getElementById("cancelPicker");
  const pendingDrawBadge = document.getElementById("pendingDrawBadge");
  const deckZone = document.getElementById("deckZone");
  const copyCodeBtn = document.getElementById("copyCodeBtn");
  const tooltip = document.getElementById("tooltip");
  const shootModal = document.getElementById("shootModal");
  const shootTargets = document.getElementById("shootTargets");
  const cancelShoot = document.getElementById("cancelShoot");
  const shootAnim = document.getElementById("shootAnim");
  const shootAnimText = document.getElementById("shootAnimText");

  let state = null;
  let pendingPlay = null;

  const CARD_INFO = {
    "1": { name: "Số 1", desc: "Lá số thường." },
    "2": { name: "Số 2", desc: "Lá số thường." },
    "3": { name: "Số 3", desc: "Lá số thường." },
    "4": { name: "Số 4", desc: "Lá số thường." },
    "5": { name: "Số 5", desc: "Lá số thường." },
    "6": { name: "Số 6", desc: "Lá số thường." },
    "7": { name: "Số 7", desc: "Lá số thường." },
    skip: { name: "Bỏ lượt", desc: "Người kế tiếp bị bỏ lượt." },
    reverse: { name: "Đảo chiều", desc: "Đảo chiều chơi." },
    draw2: { name: "+2", desc: "Người kế rút 2 lá (cộng dồn)." },
    wild: { name: "Đổi màu", desc: "Chọn màu tiếp theo." },
    wild4: { name: "Wild +4", desc: "Chọn màu + người kế rút 4." },
    chain: {
      name: "Xích",
      desc: "Chọn 2 người. 3 vòng: một người bị cộng thì cả hai cùng bị."
    },
    draw6: { name: "+6", desc: "Cộng dồn được." },
    draw8: { name: "+8", desc: "Cộng dồn được." },
    draw10: { name: "+10", desc: "Cộng dồn được." },
    draw12: { name: "+12", desc: "Cộng dồn được." },
    draw15: { name: "+15", desc: "Cộng dồn được." },
    dump: { name: "Xả bài", desc: "Bỏ hết lá cùng 1 màu trên tay." },
    trade: { name: "Đổi bài", desc: "Đổi 1 lá với người khác." },
    shield: { name: "Khiên", desc: "Né cộng trong 2 lượt." },
    extraturn: { name: "Xoay lượt", desc: "Thêm 1 lượt." },
    sync: { name: "Đồng bộ", desc: "Mọi người bỏ hết bài, rút 5 lá mới." },
    reflect: { name: "Phản chiếu", desc: "Đẩy phạt cộng sang người khác." },
    steal: { name: "Trộm", desc: "Lấy 1 Wild từ người khác." },
    lock: { name: "Khoá", desc: "Người bị chọn chịu x2 phạt trong 4 lượt." },
    toilet: { name: "Bồn cầu", desc: "Người bị chọn mất hết lá Wild." },
    reload: {
      name: "Nạp Đạn",
      desc: "+1 viên đạn. Thêm 1 lượt chỉ được BẮN."
    }
  };

  function showError(msg) {
    lobbyError.textContent = msg || "";
  }

  function switchScreen(toGame) {
    lobby.classList.toggle("active", !toGame);
    game.classList.toggle("active", toGame);
  }

  function valueLabel(value) {
    const map = {
      skip: "⊘",
      reverse: "⇄",
      draw2: "+2",
      wild: "W",
      wild4: "+4",
      chain: "⛓",
      draw6: "+6",
      draw8: "+8",
      draw10: "+10",
      draw12: "+12",
      draw15: "+15",
      dump: "✖",
      trade: "⇆",
      shield: "🛡",
      extraturn: "⏭",
      sync: "♻",
      reflect: "↩",
      steal: "🖐",
      lock: "🔒",
      toilet: "🚽",
      reload: "🔫"
    };
    return map[value] || value;
  }

  function createCardElement(card, opts = {}) {
    const el = document.createElement("div");
    el.className = `card ${card.color}${opts.table ? " table-card" : ""}`;
    if (opts.playable) el.classList.add("playable");
    if (opts.disabled) el.classList.add("disabled");

    const label = valueLabel(card.value);
    const isSpecial = !/^\d$/.test(card.value);

    el.innerHTML = `
      <div class="card-inner">
        <span class="card-corner tl">${label}</span>
        <span class="${isSpecial ? "sym" : "card-value"}">${label}</span>
        <span class="card-corner br">${label}</span>
      </div>
    `;

    const info = CARD_INFO[card.value] || { name: card.value, desc: "" };
    el.addEventListener("mouseenter", (e) => showTooltip(e, info));
    el.addEventListener("mousemove", moveTooltip);
    el.addEventListener("mouseleave", hideTooltip);
    return el;
  }

  function showTooltip(e, info) {
    tooltip.innerHTML = `<strong>${info.name}</strong>${info.desc}`;
    tooltip.classList.remove("hidden");
    moveTooltip(e);
  }
  function moveTooltip(e) {
    const pad = 14;
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    const rect = tooltip.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 8)
      x = e.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8)
      y = e.clientY - rect.height - pad;
    tooltip.style.left = x + "px";
    tooltip.style.top = y + "px";
  }
  function hideTooltip() {
    tooltip.classList.add("hidden");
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

  function canPlayCard(card, s) {
    if (!s.started || s.winner) return false;
    const me = s.players.find((p) => p.id === s.myId);
    if (!me || me.eliminated || me.mustShoot) return false;
    if (s.currentPlayerId !== s.myId) return false;
    if (s.pendingDraw > 0) {
      return (
        isDrawValue(card.value) ||
        card.value === "reflect" ||
        card.value === "shield"
      );
    }
    const top = s.topCard;
    if (!top) return true;
    return (
      card.color === "wild" ||
      card.color === s.activeColor ||
      card.value === top.value
    );
  }

  function setTableTheme(color) {
    const root = document.getElementById("game");
    root.classList.remove(
      "theme-red",
      "theme-yellow",
      "theme-green",
      "theme-blue",
      "theme-orange",
      "theme-purple"
    );
    if (color) root.classList.add("theme-" + color);
  }

  function wildCount(hand) {
    return (hand || []).filter((c) => c.color === "wild").length;
  }

  function render() {
    if (!state) return;

    roomCodeDisplay.textContent = state.code || "------";
    statusMsg.textContent = state.message || "";
    deckCount.textContent = `🃏 ${state.deckCount}`;
    directionBadge.textContent = state.direction === 1 ? "↻" : "↺";
    setTableTheme(state.activeColor);

    const me = state.players.find((p) => p.id === state.myId);
    shotsBadge.textContent = `🔫 ${me ? me.shots : 0}`;

    playersStrip.innerHTML = "";
    state.players.forEach((p) => {
      const chip = document.createElement("div");
      chip.className = "player-chip";
      if (p.isTurn) chip.classList.add("turn");
      if (p.id === state.myId) chip.classList.add("me");
      if (p.eliminated) chip.classList.add("eliminated");

      let tags = "";
      if (p.eliminated) tags += '<span class="dead-tag">LOẠI</span>';
      if (p.saidUno && p.count === 1 && !p.eliminated)
        tags += '<span class="uno-tag">UNO</span>';
      if (p.shieldTurns > 0)
        tags += `<span class="shield-tag">🛡${p.shieldTurns}</span>`;
      if (p.lockTurns > 0)
        tags += `<span class="lock-tag">🔒${p.lockTurns}</span>`;
      if (p.shots > 0 && !p.eliminated)
        tags += `<span class="shot-tag">🔫${p.shots}</span>`;

      chip.innerHTML = `
        <div class="pname">${escapeHtml(p.name)}</div>
        <div class="pcount">${p.eliminated ? "—" : p.count + " lá"}</div>
        <div class="tags">${tags}</div>
      `;

      if (
        state.started &&
        !state.winner &&
        p.id !== state.myId &&
        !p.eliminated &&
        p.count === 1 &&
        !p.saidUno
      ) {
        chip.style.cursor = "pointer";
        chip.title = "Bắt quên UNO";
        chip.addEventListener("click", () => {
          socket.emit("callUno", { code: state.code, targetId: p.id });
        });
      }
      playersStrip.appendChild(chip);
    });

    topCardEl.innerHTML = "";
    if (state.topCard) {
      topCardEl.appendChild(createCardElement(state.topCard, { table: true }));
    }

    activeColorEl.className = "color-indicator " + (state.activeColor || "");
    if (!state.activeColor) activeColorEl.style.background = "transparent";

    if (state.pendingDraw > 0) {
      pendingDrawBadge.textContent = `+${state.pendingDraw}`;
      pendingDrawBadge.classList.remove("hidden");
    } else {
      pendingDrawBadge.classList.add("hidden");
    }

    handEl.innerHTML = "";
    const isMyTurn =
      state.started &&
      !state.winner &&
      state.currentPlayerId === state.myId &&
      me &&
      !me.eliminated;

    (state.hand || []).forEach((card, idx) => {
      const playable = canPlayCard(card, state);
      const el = createCardElement(card, {
        playable: playable && isMyTurn && !me.mustShoot,
        disabled: isMyTurn && (!playable || me.mustShoot)
      });
      if (isMyTurn && playable && !me.mustShoot) {
        el.addEventListener("click", () => onCardClick(idx, card));
      }
      handEl.appendChild(el);
    });

    // UNO
    if (
      state.started &&
      !state.winner &&
      me &&
      !me.eliminated &&
      me.count === 1 &&
      !me.saidUno
    ) {
      unoBtn.classList.remove("hidden");
    } else {
      unoBtn.classList.add("hidden");
    }

    // Draw
    if (isMyTurn && !me.mustShoot) {
      drawBtn.classList.remove("hidden");
      drawBtn.textContent =
        state.pendingDraw > 0 ? `Rút ${state.pendingDraw} lá` : "Rút bài";
    } else {
      drawBtn.classList.add("hidden");
    }

    // Load ammo (3 wilds)
    if (isMyTurn && !me.mustShoot && wildCount(state.hand) >= 3) {
      loadAmmoBtn.classList.remove("hidden");
    } else {
      loadAmmoBtn.classList.add("hidden");
    }

    // Shoot
    if (isMyTurn && me.shots > 0) {
      shootBtn.classList.remove("hidden");
      shootBtn.textContent = me.mustShoot
        ? `BẮN BẮT BUỘC 🔫 (${me.shots})`
        : `Bắn 🔫 (${me.shots})`;
    } else {
      shootBtn.classList.add("hidden");
    }

    const isHost = state.players[0]?.id === state.myId;
    if (!state.started && isHost && state.players.length >= 2) {
      startPanel.classList.remove("hidden");
    } else {
      startPanel.classList.add("hidden");
    }

    if (state.winner) {
      const winner = state.players.find((p) => p.id === state.winner);
      winnerText.textContent = winner
        ? `${winner.name} đã chiến thắng!`
        : "Kết thúc ván!";
      winnerOverlay.classList.remove("hidden");
    } else {
      winnerOverlay.classList.add("hidden");
    }

    if (me && me.eliminated && state.started && !state.winner) {
      statusMsg.textContent =
        "Bạn đã bị loại — đang xem ván đấu. " + (state.message || "");
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function onCardClick(cardIndex, card) {
    const needsColor = card.color === "wild";
    const needsTwoTargets = card.value === "chain";
    const needsOneTarget = [
      "trade",
      "reflect",
      "steal",
      "lock",
      "toilet"
    ].includes(card.value);
    const needsTradeIndex = card.value === "trade";

    if (needsColor || needsTwoTargets || needsOneTarget) {
      pendingPlay = {
        cardIndex,
        value: card.value,
        needsTwoTargets,
        needsOneTarget,
        needsTradeIndex,
        targetIds: [],
        targetId: null,
        tradeIndex: 0
      };
      openPicker();
    } else {
      socket.emit("playCard", {
        code: state.code,
        cardIndex,
        color: null
      });
    }
  }

  function openPicker() {
    const v = pendingPlay.value;
    const info = CARD_INFO[v];
    pickerTitle.textContent = info ? info.name : "Chọn";

    const showTargets =
      pendingPlay.needsTwoTargets || pendingPlay.needsOneTarget;
    targetChoices.classList.toggle("hidden", !showTargets);
    tradeHint.classList.toggle("hidden", !pendingPlay.needsTradeIndex);
    targetChoices.innerHTML = "";
    pendingPlay.targetIds = [];
    pendingPlay.targetId = null;

    if (showTargets && state) {
      state.players
        .filter((p) => p.id !== state.myId && !p.eliminated)
        .forEach((p) => {
          const btn = document.createElement("button");
          btn.textContent =
            p.name +
            (pendingPlay.needsTradeIndex
              ? ` (${p.count} lá — index 0…${Math.max(0, p.count - 1)})`
              : "");
          btn.dataset.id = p.id;
          btn.addEventListener("click", () => {
            if (pendingPlay.needsTwoTargets) {
              const i = pendingPlay.targetIds.indexOf(p.id);
              if (i >= 0) {
                pendingPlay.targetIds.splice(i, 1);
                btn.classList.remove("selected");
              } else if (pendingPlay.targetIds.length < 2) {
                pendingPlay.targetIds.push(p.id);
                btn.classList.add("selected");
              }
            } else {
              [...targetChoices.children].forEach((c) =>
                c.classList.remove("selected")
              );
              btn.classList.add("selected");
              pendingPlay.targetId = p.id;
              if (pendingPlay.needsTradeIndex) {
                const max = Math.max(0, p.count - 1);
                const raw = prompt(
                  `Index lá của ${p.name} (0 đến ${max}):`,
                  "0"
                );
                const idx = parseInt(raw, 10);
                pendingPlay.tradeIndex =
                  Number.isInteger(idx) && idx >= 0 && idx <= max ? idx : 0;
              }
            }
          });
          targetChoices.appendChild(btn);
        });
    }

    pickerModal.classList.remove("hidden");
  }

  function closePicker() {
    pickerModal.classList.add("hidden");
    pendingPlay = null;
  }

  colorChoices.querySelectorAll(".color-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!pendingPlay) return;
      if (pendingPlay.needsTwoTargets && pendingPlay.targetIds.length !== 2) {
        alert("Hãy chọn đúng 2 người.");
        return;
      }
      if (pendingPlay.needsOneTarget && !pendingPlay.targetId) {
        alert("Hãy chọn 1 người.");
        return;
      }
      socket.emit("playCard", {
        code: state.code,
        cardIndex: pendingPlay.cardIndex,
        color: btn.dataset.color,
        targetId: pendingPlay.targetId || null,
        targetIds: pendingPlay.targetIds || null,
        tradeIndex: pendingPlay.tradeIndex
      });
      closePicker();
    });
  });

  cancelPicker.addEventListener("click", closePicker);

  function openShootPicker() {
    shootTargets.innerHTML = "";
    state.players
      .filter((p) => p.id !== state.myId && !p.eliminated)
      .forEach((p) => {
        const btn = document.createElement("button");
        btn.textContent = p.name;
        btn.addEventListener("click", () => {
          socket.emit("shoot", { code: state.code, targetId: p.id });
          shootModal.classList.add("hidden");
        });
        shootTargets.appendChild(btn);
      });
    shootModal.classList.remove("hidden");
  }

  cancelShoot.addEventListener("click", () => {
    shootModal.classList.add("hidden");
  });

  createBtn.addEventListener("click", () => {
    const name = nameInput.value.trim() || "Người chơi";
    showError("");
    socket.emit("createRoom", { name });
  });

  joinBtn.addEventListener("click", () => {
    const name = nameInput.value.trim() || "Người chơi";
    const code = codeInput.value.trim().toUpperCase();
    if (!code) return showError("Nhập mã phòng.");
    showError("");
    socket.emit("joinRoom", { code, name });
  });

  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") createBtn.click();
  });
  codeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") joinBtn.click();
  });

  startBtn.addEventListener("click", () => {
    socket.emit("startGame", { code: state?.code });
  });

  unoBtn.addEventListener("click", () => {
    socket.emit("sayUno", { code: state?.code });
  });

  drawBtn.addEventListener("click", () => {
    socket.emit("drawCard", { code: state?.code });
  });

  loadAmmoBtn.addEventListener("click", () => {
    socket.emit("loadAmmo", { code: state?.code });
  });

  shootBtn.addEventListener("click", () => {
    openShootPicker();
  });

  deckZone.addEventListener("click", () => {
    if (state?.currentPlayerId === state?.myId) {
      const me = state.players.find((p) => p.id === state.myId);
      if (me && !me.mustShoot && !me.eliminated) {
        socket.emit("drawCard", { code: state.code });
      }
    }
  });

  backLobbyBtn.addEventListener("click", () => location.reload());

  copyCodeBtn.addEventListener("click", () => {
    if (!state?.code) return;
    navigator.clipboard?.writeText(state.code).then(() => {
      statusMsg.textContent = "Đã sao chép mã phòng!";
    });
  });

  socket.on("joined", () => switchScreen(true));
  socket.on("state", (s) => {
    state = s;
    render();
  });
  socket.on("errorMessage", (msg) => {
    if (lobby.classList.contains("active")) showError(msg);
    else statusMsg.textContent = msg;
  });

  socket.on("shootAnim", ({ hit }) => {
    shootAnimText.textContent = hit ? "TRÚNG" : "TRƯỢT";
    shootAnim.classList.remove("hidden");
    setTimeout(() => shootAnim.classList.add("hidden"), 900);
  });
})();
