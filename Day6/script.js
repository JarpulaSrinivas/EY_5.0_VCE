const choices = {
  rock: { emoji: "✊", beats: "scissors" },
  paper: { emoji: "✋", beats: "rock" },
  scissors: { emoji: "✌️", beats: "paper" }
};

const playerChoiceDisplay = document.querySelector("#player-choice");
const computerChoiceDisplay = document.querySelector("#computer-choice");
const playerOrb = document.querySelector("#player-orb");
const computerOrb = document.querySelector("#computer-orb");
const resultDisplay = document.querySelector("#result");
const statusKicker = document.querySelector("#status-kicker");
const roundCountDisplay = document.querySelector("#round-count");
const playerScoreDisplay = document.querySelector("#player-score");
const computerScoreDisplay = document.querySelector("#computer-score");
const moveButtons = document.querySelectorAll(".move-button");
const resetButton = document.querySelector("#reset-button");

let playerScore = 0;
let computerScore = 0;
let round = 0;

function playRound(playerChoice) {
  const computerChoice = Object.keys(choices)[Math.floor(Math.random() * 3)];
  const outcome = playerChoice === computerChoice
    ? "draw"
    : choices[playerChoice].beats === computerChoice
      ? "win"
      : "lose";

  round += 1;
  playerChoiceDisplay.textContent = choices[playerChoice].emoji;
  computerChoiceDisplay.textContent = choices[computerChoice].emoji;
  roundCountDisplay.textContent = `ROUND ${String(round).padStart(2, "0")}`;

  if (outcome === "win") {
    playerScore += 1;
    resultDisplay.textContent = "You win this round!";
    statusKicker.textContent = "NICE MOVE";
    playerScoreDisplay.textContent = playerScore;
    animate(playerScoreDisplay, "score-pop");
  } else if (outcome === "lose") {
    computerScore += 1;
    resultDisplay.textContent = "They got this one.";
    statusKicker.textContent = "NEXT ROUND";
    computerScoreDisplay.textContent = computerScore;
    animate(computerScoreDisplay, "score-pop");
  } else {
    resultDisplay.textContent = "A perfect tie.";
    statusKicker.textContent = "GREAT MINDS";
  }

  resultDisplay.className = `status-message status-${outcome}`;
  animate(playerOrb, "orb-pop");
  animate(computerOrb, "orb-pop");
}

function animate(element, className) {
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

moveButtons.forEach((button) => {
  button.addEventListener("click", () => playRound(button.dataset.choice));
});

resetButton.addEventListener("click", () => {
  playerScore = 0;
  computerScore = 0;
  round = 0;
  playerScoreDisplay.textContent = "0";
  computerScoreDisplay.textContent = "0";
  playerChoiceDisplay.textContent = "?";
  computerChoiceDisplay.textContent = "?";
  roundCountDisplay.textContent = "ROUND 01";
  resultDisplay.textContent = "Choose your weapon";
  resultDisplay.className = "status-message";
  statusKicker.textContent = "MAKE YOUR MOVE";
  [playerOrb, computerOrb, playerScoreDisplay, computerScoreDisplay].forEach((element) => {
    element.classList.remove("orb-pop", "score-pop");
  });
});
