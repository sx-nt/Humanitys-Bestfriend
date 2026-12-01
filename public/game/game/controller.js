import { $ } from "../core/utils.js";
import { advanceDialogue } from "../ui/dialogue.js";
import { skipBoot } from "./boot.js";

// Índices que o controle SNES usado no jogo envia (testado no aparelho):
// 0 = X, 1 = A, 2 = B, 3 = Y, 4 = L, 9 = START.
const BUTTONS = {
    confirm: 1,     // A
    back: 2,        // B
    inventory: 0,   // X
    objectives: 3,  // Y
    blindfold: 4,
    start: 9
};
const DIRECTIONS = { up: 12, down: 13, left: 14, right: 15 };
const AXIS_DEADZONE = 0.18;
const FOCUS_REPEAT_DELAY = 180;
const CURSOR_SPEED = 620;
const SCREENS = ["start-screen", "game-over", "chapter-end"];
const BLOCKING_LAYERS = [
    "dialogue",
    "pause-menu",
    "inventory",
    "objectives",
    "safe-panel",
    "controller-help",
    "document-viewer",
    "book-reader",
    "loading-screen"
];

let animationFrame = 0;
let activeGamepadIndex = null;
let previousButtons = [];
let previousDirection = "";
let nextFocusRepeatAt = 0;
let previousFrameAt = 0;
let cursorX = 0;
let cursorY = 0;
let cursorWasActive = false;

function isControllerHelpOpen() {
    return !$("controller-help").classList.contains("hidden");
}

function getActiveModal() {
    return BLOCKING_LAYERS
        .map(id => $(id))
        .filter(layer => !layer.classList.contains("hidden"))
        .sort((first, second) => {
            const zIndexDifference =
                (Number.parseInt(getComputedStyle(second).zIndex, 10) || 0) -
                (Number.parseInt(getComputedStyle(first).zIndex, 10) || 0);
            if (zIndexDifference) return zIndexDifference;

            return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
        })[0] ?? null;
}

// Tela cheia visível (início, game over, fim) que aceita navegação por menu.
function getActiveScreen() {
    return SCREENS.map(id => $(id)).find(screen => !screen.classList.contains("hidden")) ?? null;
}

function getVisibleControls() {
    // Fora de modais e telas, não há menu para navegar: o A não pode
    // "cair" em botões da barra superior (ex.: abrir o inventário sozinho).
    const scope = getActiveModal() ?? getActiveScreen();
    if (!scope) return [];

    return [...scope.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])"
    )].filter(control =>
        control.getClientRects().length > 0 &&
        getComputedStyle(control).visibility !== "hidden" &&
        (!control.matches(".scene-hotspot") || isScenePointingMode())
    );
}

function moveFocus(direction) {
    const buttons = getVisibleControls();
    if (!buttons.length) return;

    const currentIndex = buttons.indexOf(document.activeElement);
    const nextIndex = currentIndex < 0
        ? 0
        : (currentIndex + direction + buttons.length) % buttons.length;
    buttons[nextIndex].focus({ preventScroll: false });
}

function confirmFocusedControl() {
    if (!isControllerHelpOpen() && advanceDialogue()) return;

    const controls = getVisibleControls();
    const focused = controls.includes(document.activeElement)
        ? document.activeElement
        : controls[0];
    focused?.click();
}

function pressButton(gamepad, index) {
    const pressed = Boolean(gamepad.buttons[index]?.pressed);
    const justPressed = pressed && !previousButtons[index];
    previousButtons[index] = pressed;
    return justPressed;
}

function trigger(id) {
    const button = $(id);
    if (button && button.getClientRects().length > 0 && !button.disabled) button.click();
}

function isScenePointingMode() {
    const scene = $("scene");
    const actions = $("scene-actions");
    return !scene.classList.contains("hidden") &&
        !$("interface").classList.contains("hidden") &&
        !$("game").classList.contains("scene-loading") &&
        !BLOCKING_LAYERS.some(id => !$(id).classList.contains("hidden")) &&
        getComputedStyle(actions).visibility !== "hidden";
}

function getDirection(gamepad) {
    const left = gamepad.buttons[DIRECTIONS.left]?.pressed ? -1 : 0;
    const right = gamepad.buttons[DIRECTIONS.right]?.pressed ? 1 : 0;
    const up = gamepad.buttons[DIRECTIONS.up]?.pressed ? -1 : 0;
    const down = gamepad.buttons[DIRECTIONS.down]?.pressed ? 1 : 0;
    const axisX = Math.abs(gamepad.axes[0] ?? 0) >= AXIS_DEADZONE ? gamepad.axes[0] : 0;
    const axisY = Math.abs(gamepad.axes[1] ?? 0) >= AXIS_DEADZONE ? gamepad.axes[1] : 0;
    return {
        x: left || right || axisX,
        y: up || down || axisY
    };
}

function moveVirtualCursor(gamepad, deltaSeconds) {
    const game = $("game");
    const cursor = $("game-cursor");
    const bounds = game.getBoundingClientRect();
    const direction = getDirection(gamepad);
    const magnitude = Math.hypot(direction.x, direction.y) || 1;
    const scale = CURSOR_SPEED * Math.min(deltaSeconds, 0.05) / magnitude;

    cursorX = Math.max(0, Math.min(bounds.width - 1, cursorX + direction.x * scale));
    cursorY = Math.max(0, Math.min(bounds.height - 1, cursorY + direction.y * scale));
    cursor.style.left = `${cursorX}px`;
    cursor.style.top = `${cursorY}px`;

    const gameBounds = game.getBoundingClientRect();
    const hovered = document.elementFromPoint(gameBounds.left + cursorX, gameBounds.top + cursorY);
    const target = hovered?.closest(".scene-hotspot, .scene-text-action");
    document.querySelectorAll(".scene-text-action.cursor-hover").forEach(button => {
        if (button !== target) button.classList.remove("cursor-hover");
    });
    target?.classList.toggle("cursor-hover", target.matches(".scene-text-action"));
    cursor.dataset.target = String(Boolean(target));
}

function clickHotspotAtCursor() {
    const game = $("game");
    const bounds = game.getBoundingClientRect();
    const target = document.elementFromPoint(bounds.left + cursorX, bounds.top + cursorY)
        ?.closest(".scene-hotspot, .scene-text-action");
    target?.click();
}

function moveMenuFocus(gamepad, now) {
    const { x, y } = getDirection(gamepad);
    const direction = Math.abs(y) >= Math.abs(x)
        ? (y < -AXIS_DEADZONE ? "up" : y > AXIS_DEADZONE ? "down" : "")
        : (x < -AXIS_DEADZONE ? "left" : x > AXIS_DEADZONE ? "right" : "");

    if (!direction) {
        previousDirection = "";
        nextFocusRepeatAt = 0;
        return;
    }

    if (direction !== previousDirection || now >= nextFocusRepeatAt) {
        moveFocus(direction === "up" || direction === "left" ? -1 : 1);
        nextFocusRepeatAt = now + FOCUS_REPEAT_DELAY;
    }
    previousDirection = direction;
}

function updateCursorMode() {
    const scene = $("scene");
    const cursor = $("game-cursor");
    const active = activeGamepadIndex !== null && isScenePointingMode();
    scene.classList.toggle("controller-active", active);
    cursor.classList.toggle("hidden", !active);

    if (active && !cursorWasActive) {
        const bounds = $("game").getBoundingClientRect();
        const sceneBounds = scene.getBoundingClientRect();
        cursorX = sceneBounds.left - bounds.left + sceneBounds.width * 0.5;
        cursorY = sceneBounds.top - bounds.top + sceneBounds.height * 0.68;
        cursor.style.left = `${cursorX}px`;
        cursor.style.top = `${cursorY}px`;
    }
    cursorWasActive = active;
    return active;
}

function pollGamepad(now) {
    const gamepad = activeGamepadIndex === null
        ? null
        : navigator.getGamepads?.()[activeGamepadIndex];

    if (gamepad?.connected) {
        const deltaSeconds = previousFrameAt ? (now - previousFrameAt) / 1000 : 0;
        const pointing = updateCursorMode();

        if (pointing) moveVirtualCursor(gamepad, deltaSeconds);
        else moveMenuFocus(gamepad, now);

        if (pressButton(gamepad, BUTTONS.confirm)) {
            if (pointing) clickHotspotAtCursor();
            else if (isControllerHelpOpen()) confirmFocusedControl();
            else if (!skipBoot()) confirmFocusedControl();
        }
        if (pressButton(gamepad, BUTTONS.back)) {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        }

        const activeModal = getActiveModal();
        const inventoryPressed = pressButton(gamepad, BUTTONS.inventory);
        const objectivesPressed = pressButton(gamepad, BUTTONS.objectives);
        const blindfoldPressed = pressButton(gamepad, BUTTONS.blindfold);
        // X e Y abrem e também fecham o próprio painel (e trocam entre eles)
        const panelOpen = !activeModal || ["inventory", "objectives"].includes(activeModal.id);
        if (panelOpen && inventoryPressed) trigger("inventory-toggle");
        if (panelOpen && objectivesPressed) trigger("objectives-toggle");
        if (!activeModal && blindfoldPressed) trigger("blindfold-button");
        if (pressButton(gamepad, BUTTONS.start)) {
            if (!$("start-screen").classList.contains("hidden")) trigger("start-button");
            else if (!activeModal) trigger("pause-button");
            else if (activeModal.id === "pause-menu") trigger("resume-button");
        }
        previousFrameAt = now;
    }

    animationFrame = requestAnimationFrame(pollGamepad);
}

function setConnected(gamepad) {
    const status = $("controller-status");
    activeGamepadIndex = gamepad?.index ?? null;
    previousButtons = [];
    previousDirection = "";
    previousFrameAt = 0;
    cursorWasActive = false;
    $("game").classList.toggle("controller-connected", Boolean(gamepad));
    status.textContent = gamepad
        ? "CONTROLE CONECTADO · A confirma/avança · B volta/fecha painéis · X inventário · Y objetivos · L venda · START inicia/pausa."
        : "CONTROLE NÃO CONECTADO · Use mouse/teclado ou conecte um controle compatível.";

    if (gamepad && !animationFrame) animationFrame = requestAnimationFrame(pollGamepad);
    if (!gamepad && animationFrame) {
        cancelAnimationFrame(animationFrame);
        animationFrame = 0;
        $("scene").classList.remove("controller-active");
        $("game-cursor").classList.add("hidden");
    }
}

export function initGamepad() {
    document.addEventListener("scene-text-action-focused", event => {
        if (activeGamepadIndex === null) return;

        const gameBounds = $("game").getBoundingClientRect();
        const buttonBounds = event.detail.button.getBoundingClientRect();
        cursorX = buttonBounds.left + buttonBounds.width / 2 - gameBounds.left;
        cursorY = buttonBounds.top + buttonBounds.height / 2 - gameBounds.top;
        const cursor = $("game-cursor");
        cursor.style.left = `${cursorX}px`;
        cursor.style.top = `${cursorY}px`;
        cursor.dataset.target = "true";
        cursor.classList.remove("hidden");
        $("scene").classList.add("controller-active");
        cursorWasActive = true;
    });

    window.addEventListener("gamepadconnected", event => setConnected(event.gamepad));
    window.addEventListener("gamepaddisconnected", event => {
        if (event.gamepad.index === activeGamepadIndex) setConnected(null);
    });

    const connected = [...(navigator.getGamepads?.() ?? [])].find(gamepad => gamepad?.connected);
    if (connected) setConnected(connected);
}
