const PIECES = {
  K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
  k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟"
};
const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
const START_BOARD = [
  ..."rnbqkbnr", ..."pppppppp",
  ...Array(32).fill(null),
  ..."PPPPPPPP", ..."RNBQKBNR"
];
const $ = (selector) => document.querySelector(selector);

let game = createGame();
let selectedSquare = null;
let legalTargets = [];
let flipped = false;
let mode = "computer";
let computerLevel = 2;
let humanSide = "w";
let peer = null;
let connection = null;
let onlineRole = null;
let pendingPromotion = null;
let lastMove = null;
let finished = false;

function createGame() {
  const position = {
    board: START_BOARD.slice(),
    turn: "w",
    castling: "KQkq",
    enPassant: null,
    halfmove: 0,
    fullmove: 1,
    history: [],
    repetitions: new Map()
  };
  position.repetitions.set(positionKey(position), 1);
  return position;
}

function clonePosition(position) {
  return {
    board: position.board.slice(),
    turn: position.turn,
    castling: position.castling,
    enPassant: position.enPassant,
    halfmove: position.halfmove,
    fullmove: position.fullmove,
    history: position.history,
    repetitions: position.repetitions
  };
}

function colorOf(piece) {
  if (!piece) return null;
  return piece === piece.toUpperCase() ? "w" : "b";
}

function inside(row, col) {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

function toIndex(row, col) {
  return row * 8 + col;
}

function algebraic(index) {
  return String.fromCharCode(97 + index % 8) + (8 - Math.floor(index / 8));
}

function positionKey(position) {
  return position.board.join("") + position.turn + position.castling + (position.enPassant ?? "-");
}

function isAttacked(position, square, byColor) {
  const row = Math.floor(square / 8);
  const col = square % 8;
  const pawnRow = row + (byColor === "w" ? 1 : -1);
  for (const dc of [-1, 1]) {
    if (inside(pawnRow, col + dc)) {
      const piece = position.board[toIndex(pawnRow, col + dc)];
      if (piece && colorOf(piece) === byColor && piece.toLowerCase() === "p") return true;
    }
  }
  const knightSteps = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  for (const [dr, dc] of knightSteps) {
    if (!inside(row + dr, col + dc)) continue;
    const piece = position.board[toIndex(row + dr, col + dc)];
    if (piece && colorOf(piece) === byColor && piece.toLowerCase() === "n") return true;
  }
  for (const [dr, dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) {
    for (let distance = 1; distance < 8; distance++) {
      const r = row + dr * distance;
      const c = col + dc * distance;
      if (!inside(r, c)) break;
      const piece = position.board[toIndex(r, c)];
      if (!piece) continue;
      if (colorOf(piece) === byColor) {
        const type = piece.toLowerCase();
        if (distance === 1 && type === "k") return true;
        if ((dr === 0 || dc === 0) && (type === "r" || type === "q")) return true;
        if (dr !== 0 && dc !== 0 && (type === "b" || type === "q")) return true;
      }
      break;
    }
  }
  return false;
}

function kingSquare(position, color) {
  return position.board.indexOf(color === "w" ? "K" : "k");
}

function inCheck(position, color) {
  const square = kingSquare(position, color);
  return square !== -1 && isAttacked(position, square, color === "w" ? "b" : "w");
}

function addMove(moves, from, to, extras = {}) {
  moves.push({ from, to, ...extras });
}

function pseudoMoves(position, color = position.turn) {
  const moves = [];
  for (let from = 0; from < 64; from++) {
    const piece = position.board[from];
    if (!piece || colorOf(piece) !== color) continue;
    const type = piece.toLowerCase();
    const row = Math.floor(from / 8);
    const col = from % 8;
    if (type === "p") {
      const direction = color === "w" ? -1 : 1;
      const startRow = color === "w" ? 6 : 1;
      const promotionRow = color === "w" ? 0 : 7;
      const oneRow = row + direction;
      if (inside(oneRow, col) && !position.board[toIndex(oneRow, col)]) {
        const to = toIndex(oneRow, col);
        if (oneRow === promotionRow) {
          for (const promotion of ["q", "r", "b", "n"]) addMove(moves, from, to, { promotion });
        } else {
          addMove(moves, from, to);
          const twoRow = row + direction * 2;
          if (row === startRow && !position.board[toIndex(twoRow, col)]) {
            addMove(moves, from, toIndex(twoRow, col));
          }
        }
      }
      for (const dc of [-1, 1]) {
        const r = row + direction;
        const c = col + dc;
        if (!inside(r, c)) continue;
        const to = toIndex(r, c);
        const target = position.board[to];
        if ((target && colorOf(target) !== color && target.toLowerCase() !== "k") || to === position.enPassant) {
          if (r === promotionRow) {
            for (const promotion of ["q", "r", "b", "n"]) addMove(moves, from, to, { promotion, enPassant: to === position.enPassant });
          } else {
            addMove(moves, from, to, { enPassant: to === position.enPassant });
          }
        }
      }
      continue;
    }
    const directions = type === "n"
      ? [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
      : type === "k"
        ? [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]
        : type === "b" ? [[-1,-1],[-1,1],[1,-1],[1,1]]
          : type === "r" ? [[-1,0],[0,-1],[0,1],[1,0]]
            : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
    for (const [dr, dc] of directions) {
      for (let distance = 1; distance < 8; distance++) {
        const r = row + dr * distance;
        const c = col + dc * distance;
        if (!inside(r, c)) break;
        const to = toIndex(r, c);
        const target = position.board[to];
        if (!target) {
          addMove(moves, from, to);
        } else {
          if (colorOf(target) !== color && target.toLowerCase() !== "k") addMove(moves, from, to);
          break;
        }
        if (type === "n" || type === "k") break;
      }
    }
    if (type === "k" && !inCheck(position, color)) {
      const home = color === "w" ? 60 : 4;
      const rights = color === "w" ? ["K", "Q"] : ["k", "q"];
      const enemy = color === "w" ? "b" : "w";
      if (from === home && position.board[home] === (color === "w" ? "K" : "k")) {
        if (position.castling.includes(rights[0]) &&
            !position.board[home + 1] && !position.board[home + 2] &&
            position.board[home + 3] === (color === "w" ? "R" : "r") &&
            !isAttacked(position, home + 1, enemy) && !isAttacked(position, home + 2, enemy)) {
          addMove(moves, from, home + 2, { castle: "king" });
        }
        if (position.castling.includes(rights[1]) &&
            !position.board[home - 1] && !position.board[home - 2] && !position.board[home - 3] &&
            position.board[home - 4] === (color === "w" ? "R" : "r") &&
            !isAttacked(position, home - 1, enemy) && !isAttacked(position, home - 2, enemy)) {
          addMove(moves, from, home - 2, { castle: "queen" });
        }
      }
    }
  }
  return moves;
}

function applyMove(position, move, record = true) {
  const next = clonePosition(position);
  const piece = next.board[move.from];
  const captured = move.enPassant ? next.board[move.to + (colorOf(piece) === "w" ? 8 : -8)] : next.board[move.to];
  next.board[move.to] = move.promotion
    ? (colorOf(piece) === "w" ? move.promotion.toUpperCase() : move.promotion)
    : piece;
  next.board[move.from] = null;
  if (move.enPassant) next.board[move.to + (colorOf(piece) === "w" ? 8 : -8)] = null;
  if (move.castle === "king") {
    next.board[move.to - 1] = next.board[move.to + 1];
    next.board[move.to + 1] = null;
  } else if (move.castle === "queen") {
    next.board[move.to + 1] = next.board[move.to - 2];
    next.board[move.to - 2] = null;
  }
  let rights = next.castling;
  if (piece === "K") rights = rights.replace(/[KQ]/g, "");
  if (piece === "k") rights = rights.replace(/[kq]/g, "");
  if (move.from === 63 || move.to === 63) rights = rights.replace("K", "");
  if (move.from === 56 || move.to === 56) rights = rights.replace("Q", "");
  if (move.from === 7 || move.to === 7) rights = rights.replace("k", "");
  if (move.from === 0 || move.to === 0) rights = rights.replace("q", "");
  next.castling = rights;
  next.enPassant = Math.abs(move.to - move.from) === 16 && piece.toLowerCase() === "p"
    ? (move.from + move.to) / 2 : null;
  next.halfmove = piece.toLowerCase() === "p" || captured ? 0 : next.halfmove + 1;
  if (next.turn === "b") next.fullmove++;
  next.turn = next.turn === "w" ? "b" : "w";
  if (record) {
    const san = moveNotation(position, move, captured);
    next.history = position.history.concat({ move: { ...move }, san });
    const key = positionKey(next);
    next.repetitions = new Map(position.repetitions);
    next.repetitions.set(key, (next.repetitions.get(key) || 0) + 1);
  }
  return next;
}

function legalMoves(position, color = position.turn) {
  return pseudoMoves(position, color).filter((move) => {
    const next = applyMove(position, move, false);
    return !inCheck(next, color);
  });
}

function moveNotation(position, move, captured) {
  const piece = position.board[move.from];
  if (move.castle === "king") return "O-O";
  if (move.castle === "queen") return "O-O-O";
  const type = piece.toLowerCase();
  const capture = captured || move.enPassant;
  let text = type === "p" ? (capture ? String.fromCharCode(97 + move.from % 8) : "") : piece.toUpperCase();
  if (capture) text += "x";
  text += algebraic(move.to);
  if (move.promotion) text += "=" + move.promotion.toUpperCase();
  const next = applyMove(position, move, false);
  if (inCheck(next, next.turn)) {
    text += legalMoves(next).length ? "+" : "#";
  }
  return text;
}

function gameResult(position) {
  const moves = legalMoves(position);
  if (!moves.length) {
    return inCheck(position, position.turn)
      ? { over: true, text: `Checkmate. ${position.turn === "w" ? "Black" : "White"} wins.` }
      : { over: true, text: "Draw by stalemate." };
  }
  if (position.halfmove >= 100) return { over: true, text: "Draw by the fifty-move rule." };
  if ((position.repetitions.get(positionKey(position)) || 0) >= 3) return { over: true, text: "Draw by threefold repetition." };
  if (isInsufficientMaterial(position)) return { over: true, text: "Draw by insufficient material." };
  return { over: false, check: inCheck(position, position.turn) };
}

function isInsufficientMaterial(position) {
  const pieces = position.board.filter(Boolean).map((piece) => piece.toLowerCase());
  if (pieces.some((piece) => ["p", "r", "q"].includes(piece))) return false;
  const minors = position.board.map((piece, index) => ({ piece, index })).filter(({ piece }) => piece && piece.toLowerCase() !== "k");
  if (minors.length <= 1) return true;
  return minors.every(({ piece }) => piece.toLowerCase() === "b") &&
    minors.every(({ index }) => (Math.floor(index / 8) + index % 8) % 2 === (Math.floor(minors[0].index / 8) + minors[0].index % 8) % 2);
}

function evaluate(position) {
  let score = 0;
  for (let index = 0; index < 64; index++) {
    const piece = position.board[index];
    if (!piece) continue;
    const color = colorOf(piece);
    const type = piece.toLowerCase();
    const row = Math.floor(index / 8);
    const col = index % 8;
    const advance = color === "w" ? 6 - row : row - 1;
    let positional = 0;
    if (type === "p") positional = advance * 7 - Math.abs(3.5 - col) * 2;
    if (type === "n" || type === "b") positional = 12 - (Math.abs(3.5 - row) + Math.abs(3.5 - col)) * 5;
    if (type === "q") positional = 5 - (Math.abs(3.5 - row) + Math.abs(3.5 - col)) * 2;
    const value = PIECE_VALUES[type] + positional;
    score += color === "w" ? value : -value;
  }
  return score;
}

function search(position, depth, alpha, beta) {
  const moves = legalMoves(position);
  if (!moves.length) return inCheck(position, position.turn)
    ? (position.turn === "w" ? -100000 - depth : 100000 + depth)
    : 0;
  if (depth === 0 || position.halfmove >= 100) return evaluate(position);
  const maximizing = position.turn === "w";
  moves.sort((a, b) => moveOrdering(position, b) - moveOrdering(position, a));
  if (maximizing) {
    let best = -Infinity;
    for (const move of moves) {
      best = Math.max(best, search(applyMove(position, move, false), depth - 1, alpha, beta));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const move of moves) {
    best = Math.min(best, search(applyMove(position, move, false), depth - 1, alpha, beta));
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

function moveOrdering(position, move) {
  const attacker = position.board[move.from].toLowerCase();
  const victim = move.enPassant ? "p" : position.board[move.to]?.toLowerCase();
  return (victim ? PIECE_VALUES[victim] * 10 - PIECE_VALUES[attacker] : 0) + (move.promotion ? PIECE_VALUES[move.promotion] : 0);
}

function chooseComputerMove(position, level) {
  const moves = legalMoves(position);
  if (level === 1) return moves[Math.floor(Math.random() * moves.length)];
  const depth = level === 2 ? 2 : 3;
  let bestMoves = [];
  let best = position.turn === "w" ? -Infinity : Infinity;
  for (const move of moves) {
    const score = search(applyMove(position, move, false), depth - 1, -Infinity, Infinity);
    if ((position.turn === "w" && score > best) || (position.turn === "b" && score < best)) {
      best = score;
      bestMoves = [move];
    } else if (score === best) {
      bestMoves.push(move);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

function render() {
  renderBoard();
  renderMoves();
  renderStatus();
  renderPlayers();
  $("#undo-button").disabled = finished || (mode === "online" && !onlineRole);
}

function renderBoard() {
  const board = $("#board");
  board.replaceChildren();
  const checkedKing = inCheck(game, game.turn) ? kingSquare(game, game.turn) : -1;
  for (let displayRow = 0; displayRow < 8; displayRow++) {
    for (let displayCol = 0; displayCol < 8; displayCol++) {
      const row = flipped ? 7 - displayRow : displayRow;
      const col = flipped ? 7 - displayCol : displayCol;
      const index = toIndex(row, col);
      const square = document.createElement("button");
      square.type = "button";
      square.className = `square ${(row + col) % 2 === 0 ? "light" : "dark"}`;
      square.setAttribute("role", "gridcell");
      square.setAttribute("aria-label", `${algebraic(index)}${game.board[index] ? ` ${pieceName(game.board[index])}` : ""}`);
      square.dataset.square = index;
      if (selectedSquare === index) square.classList.add("selected");
      if (lastMove && (lastMove.from === index || lastMove.to === index)) square.classList.add("last-move");
      if (checkedKing === index) square.classList.add("check");
      if (legalTargets.includes(index)) {
        const move = legalMoves(game).find((candidate) => candidate.from === selectedSquare && candidate.to === index);
        square.classList.add("legal-target");
        if (game.board[index] || move?.enPassant) square.classList.add("capture-target");
      }
      const piece = game.board[index];
      if (piece) {
        const glyph = document.createElement("span");
        glyph.className = `piece ${colorOf(piece) === "w" ? "white-piece" : "black-piece"}`;
        glyph.textContent = PIECES[piece];
        square.append(glyph);
      }
      if (displayCol === 0) {
        const coordinate = document.createElement("span");
        coordinate.className = "coordinate";
        coordinate.textContent = 8 - row;
        square.append(coordinate);
      }
      if (displayRow === 7) {
        const coordinate = document.createElement("span");
        coordinate.className = "coordinate";
        coordinate.textContent = String.fromCharCode(97 + col);
        square.append(coordinate);
      }
      square.addEventListener("click", onSquareClick);
      board.append(square);
    }
  }
}

function pieceName(piece) {
  const names = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
  return `${colorOf(piece) === "w" ? "white" : "black"} ${names[piece.toLowerCase()]}`;
}

function renderMoves() {
  const list = $("#move-list");
  list.replaceChildren();
  if (!game.history.length) {
    const empty = document.createElement("span");
    empty.className = "empty-moves";
    empty.textContent = "Your first move is waiting.";
    list.append(empty);
  } else {
    for (let i = 0; i < game.history.length; i += 2) {
      const entry = document.createElement("span");
      entry.className = "move-entry";
      const number = document.createElement("span");
      number.className = "move-number";
      number.textContent = `${Math.floor(i / 2) + 1}.`;
      entry.append(number, document.createTextNode(game.history[i].san));
      if (game.history[i + 1]) entry.append(document.createTextNode(`  ${game.history[i + 1].san}`));
      list.append(entry);
    }
  }
  $("#move-count").textContent = `${game.history.length} ${game.history.length === 1 ? "move" : "moves"}`;
  list.scrollTop = list.scrollHeight;
}

function renderStatus() {
  const status = gameResult(game);
  finished = finished || status.over;
  const el = $("#game-status");
  el.classList.toggle("check-status", status.check);
  let message = status.text;
  if (!status.over) {
    if (mode === "online" && !connection) message = "Create or join a room to play online.";
    else if (mode === "computer" && game.turn === humanSide) message = status.check ? "You are in check. Find a safe move." : "Your move. Take your time.";
    else if (mode === "computer") message = status.check ? "The computer is in check." : "The computer is thinking…";
    else if (mode === "online") message = status.check ? "Check. Find a safe move." : game.turn === (onlineRole === "host" ? "w" : "b") ? "Your move. Take your time." : "Waiting for your opponent…";
    else message = status.check ? "Check. Find a safe move." : `${game.turn === "w" ? "White" : "Black"} to move.`;
  }
  el.replaceChildren();
  const dot = document.createElement("span");
  dot.className = "status-dot";
  el.append(dot, document.createTextNode(` ${message}`));
}

function renderPlayers() {
  if (mode === "computer") {
    $("#opponent-name").textContent = "The computer";
    const computerSide = humanSide === "w" ? "b" : "w";
    $("#opponent-detail").textContent = `${["Easy · finding your feet", "Medium · thoughtful", "Hard · bring your best"][computerLevel - 1]} · ${computerSide === "w" ? "White" : "Black"}${game.turn === computerSide ? " · to move" : ""}`;
    $("#you-detail").textContent = `${humanSide === "w" ? "White" : "Black"} · ${game.turn === humanSide ? "your move" : "waiting"}`;
    $(".opponent-avatar").textContent = PIECES[computerSide === "w" ? "K" : "k"];
    $(".you-avatar").textContent = PIECES[humanSide === "w" ? "K" : "k"];
  } else if (mode === "online") {
    $("#opponent-name").textContent = connection ? "Your opponent" : "Online opponent";
    $("#opponent-detail").textContent = onlineRole ? (onlineRole === "host" ? "Black · connected" : "White · connected") : "Waiting for a connection";
    $("#you-detail").textContent = onlineRole === "host" ? "White · your move" : onlineRole === "guest" ? "Black · your move" : "Choose a room to begin";
    $(".opponent-avatar").textContent = PIECES[onlineRole === "guest" ? "K" : "k"];
    $(".you-avatar").textContent = PIECES[onlineRole === "guest" ? "k" : "K"];
  } else {
    $("#opponent-name").textContent = "Player 2";
    $("#opponent-detail").textContent = "Playing together";
    $("#you-name").textContent = "Player 1";
    $("#you-detail").textContent = `Playing as ${flipped ? "Black" : "White"}`;
    $(".opponent-avatar").textContent = PIECES[flipped ? "K" : "k"];
    $(".you-avatar").textContent = PIECES[flipped ? "k" : "K"];
  }
  if (mode !== "local") $("#you-name").textContent = "You";
}

function onSquareClick(event) {
  if (finished || !canLocalMove()) return;
  const target = Number(event.currentTarget.dataset.square);
  const piece = game.board[target];
  if (selectedSquare !== null && legalTargets.includes(target)) {
    const choices = legalMoves(game).filter((move) => move.from === selectedSquare && move.to === target);
    if (choices.length > 1 && choices[0].promotion) {
      pendingPromotion = choices;
      const dialog = $("#promotion-dialog");
      dialog.addEventListener("close", onPromotionChoice, { once: true });
      dialog.showModal();
      return;
    }
    playMove(choices[0]);
    return;
  }
  if (piece && colorOf(piece) === game.turn) {
    selectedSquare = target;
    legalTargets = legalMoves(game).filter((move) => move.from === target).map((move) => move.to);
  } else {
    selectedSquare = null;
    legalTargets = [];
  }
  renderBoard();
}

function onPromotionChoice() {
  if (!pendingPromotion) return;
  const promotion = $("#promotion-dialog").returnValue;
  const move = pendingPromotion.find((choice) => choice.promotion === promotion);
  pendingPromotion = null;
  if (move) playMove(move);
}

function canLocalMove() {
  if (mode === "computer") return game.turn === humanSide;
  if (mode === "online") return connection && ((onlineRole === "host" && game.turn === "w") || (onlineRole === "guest" && game.turn === "b"));
  return true;
}

function playMove(move, received = false) {
  if (!move) return;
  const mover = game.turn;
  game = applyMove(game, move);
  lastMove = { from: move.from, to: move.to };
  selectedSquare = null;
  legalTargets = [];
  const status = gameResult(game);
  if (status.over) finished = true;
  render();
  if (connection && !received) {
    connection.send({ type: "move", from: move.from, to: move.to, promotion: move.promotion || null });
  }
  if (mode === "computer" && !finished && game.turn !== humanSide) {
    setTimeout(() => {
      if (mode !== "computer" || finished) return;
      const computerMove = chooseComputerMove(game, computerLevel);
      playMove(computerMove);
    }, 350);
  }
  if (mover !== game.turn && mode === "computer") $("#setup-footnote").textContent = "A thoughtful move. The board is yours.";
}

function resetGame() {
  game = createGame();
  selectedSquare = null;
  legalTargets = [];
  lastMove = null;
  finished = false;
  $("#setup-footnote").textContent = "No rush. There’s always another move.";
  if (mode === "computer" && humanSide === "b") {
    render();
    setTimeout(() => {
      if (mode === "computer" && !finished && game.turn !== humanSide) playMove(chooseComputerMove(game, computerLevel));
    }, 350);
    return;
  }
  render();
}

function setMode(nextMode) {
  if (peer) closeOnline();
  mode = nextMode;
  flipped = mode === "computer" && humanSide === "b";
  document.querySelectorAll(".mode-button").forEach((button) => {
    const active = button.dataset.mode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  $("#level-wrap").hidden = mode !== "computer";
  $("#side-wrap").hidden = mode !== "computer";
  $("#online-controls").hidden = mode !== "online";
  $("#new-game").hidden = mode === "online";
  $("#setup-heading").textContent = mode === "computer" ? "A match with the computer" : mode === "local" ? "A game for two, right here" : "A friend, wherever they are";
  $("#setup-footnote").textContent = mode === "online" ? "Online play needs an internet connection." : "No rush. There’s always another move.";
  resetGame();
}

function closeOnline() {
  if (connection) connection.close();
  if (peer) peer.destroy();
  connection = null;
  peer = null;
  onlineRole = null;
  $("#room-info").hidden = true;
}

function showRoomMessage(message) {
  const roomInfo = $("#room-info");
  roomInfo.hidden = false;
  roomInfo.textContent = message;
}

function setupConnection(conn, role) {
  connection = conn;
  onlineRole = role;
  flipped = role === "guest";
  conn.on("open", () => {
    if (role === "guest") conn.send({ type: "ready" });
    showRoomMessage(role === "host" ? "Room ready. Share this code with your friend: " + peer.id : "Connected! You are playing Black.");
    resetGame();
  });
  conn.on("data", (data) => {
    if (!data || typeof data !== "object") return;
    if (data.type === "move") {
      const move = legalMoves(game).find((candidate) => candidate.from === data.from && candidate.to === data.to && (candidate.promotion || null) === (data.promotion || null));
      if (move) playMove(move, true);
    } else if (data.type === "resign") {
      finished = true;
      const message = onlineRole === "host" ? "Your opponent resigned. You win." : "You resigned. Your opponent wins.";
      $("#game-status").replaceChildren();
      const dot = document.createElement("span");
      dot.className = "status-dot";
      $("#game-status").append(dot, document.createTextNode(` ${message}`));
      renderBoard();
    } else if (data.type === "ready" && role === "host") {
      showRoomMessage("Your friend is connected. You are White; your friend is Black.");
    }
  });
  conn.on("close", () => {
    connection = null;
    showRoomMessage("Your opponent disconnected. You can create or join another room.");
    render();
  });
  conn.on("error", (error) => {
    showRoomMessage(`Connection error: ${error.message || "please try again."}`);
  });
}

function createOnlineRoom() {
  if (typeof Peer === "undefined") {
    showRoomMessage("Online play could not load. Check your internet connection and refresh.");
    return;
  }
  closeOnline();
  showRoomMessage("Creating your room…");
  peer = new Peer();
  peer.on("open", (id) => {
    showRoomMessage(`Room code: ${id} — share this with your friend.`);
  });
  peer.on("connection", (conn) => setupConnection(conn, "host"));
  peer.on("error", (error) => showRoomMessage(`Could not create room: ${error.type}. Please try again.`));
}

function joinOnlineRoom() {
  const roomCode = $("#peer-input").value.trim();
  if (!roomCode) {
    showRoomMessage("Enter your friend's room code first.");
    return;
  }
  if (typeof Peer === "undefined") {
    showRoomMessage("Online play could not load. Check your internet connection and refresh.");
    return;
  }
  closeOnline();
  showRoomMessage("Joining your friend's room…");
  peer = new Peer();
  peer.on("open", () => {
    const conn = peer.connect(roomCode, { reliable: true });
    setupConnection(conn, "guest");
  });
  peer.on("error", (error) => showRoomMessage(`Could not join room: ${error.type}. Check the code and try again.`));
}

function undoMove() {
  if (finished || !game.history.length || mode === "online") return;
  if (mode === "computer") {
    if (game.history.length < 2) return;
    game = restoreGame(game, game.history.length - 2);
  } else {
    game = restoreGame(game, game.history.length - 1);
  }
  lastMove = game.history.length ? game.history[game.history.length - 1].move : null;
  finished = false;
  selectedSquare = null;
  legalTargets = [];
  render();
}

function restoreGame(current, moveCount) {
  let restored = createGame();
  for (let i = 0; i < moveCount; i++) restored = applyMove(restored, current.history[i].move);
  return restored;
}

function resign() {
  if (finished) return;
  finished = true;
  if (connection) connection.send({ type: "resign" });
  const winner = mode === "computer" ? "The computer wins. There is always another game." : mode === "local" ? `${game.turn === "w" ? "Black" : "White"} wins by resignation.` : "You resigned. Start a new room to play again.";
  $("#game-status").replaceChildren();
  const dot = document.createElement("span");
  dot.className = "status-dot";
  $("#game-status").append(dot, document.createTextNode(` ${winner}`));
  $("#game-status").classList.remove("check-status");
  renderBoard();
  $("#undo-button").disabled = true;
}

document.querySelectorAll(".mode-button").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
$("#level-select").addEventListener("change", (event) => {
  computerLevel = Number(event.target.value);
  resetGame();
});
$("#side-select").addEventListener("change", (event) => {
  humanSide = event.target.value;
  flipped = humanSide === "b";
  resetGame();
});
$("#new-game").addEventListener("click", resetGame);
$("#flip-board").addEventListener("click", () => { flipped = !flipped; renderBoard(); });
$("#undo-button").addEventListener("click", undoMove);
$("#resign-button").addEventListener("click", resign);
$("#host-button").addEventListener("click", createOnlineRoom);
$("#join-button").addEventListener("click", joinOnlineRoom);
$("#peer-input").addEventListener("keydown", (event) => { if (event.key === "Enter") joinOnlineRoom(); });
render();
