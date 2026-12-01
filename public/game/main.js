// PONTO DE ENTRADA: conecta os módulos e registra os eventos da página.
import { $ } from "./core/utils.js";
import { setupUiSounds, playUiSound } from "./core/audio.js";
import { state, safeCode } from "./core/state.js";
import { advanceDialogue, isDialogueOpen, skipTyping } from "./ui/dialogue.js";
import { crtTransition } from "./ui/transitions.js";
import { initObjectives, closeObjectives } from "./ui/objectives.js";
import { initNotifications } from "./ui/notifications.js";
import { togglePause, saveGame, updateBlindfoldButton } from "./ui/hud.js";
import { setOpenableItems, toggleInventory, closeInventory } from "./ui/inventory.js";
import { initReaders, openDocumentViewer, openBookReader } from "./ui/readers.js";
import { initSafePanel, closeSafePanel } from "./ui/safe.js";
import { setSceneUIRenderer, isInteractionBlocked } from "./game/scene-loader.js";
import { updateSceneActions, getBackToRoomAction } from "./game/actions.js";
import { toggleBlindfold } from "./game/blindfold.js";
import { unlockSafe, requestSafeHint } from "./game/house.js";
import { startBoot, skipBoot } from "./game/boot.js";
import { startGame, restartGame, handleBookClosed, setOnGameStarted } from "./game/flow.js";
import { initGamepad } from "./game/controller.js";


const boot = () => startBoot(startGame);

function toggleControllerHelp() {
    const button = $("controller-help-toggle");
    const panel = $("controller-help");
    const expanded = button.getAttribute("aria-expanded") !== "true";

    button.setAttribute("aria-expanded", String(expanded));
    button.setAttribute("aria-label", expanded ? "Ocultar controles" : "Mostrar controles");
    panel.classList.toggle("hidden", !expanded);

    if (expanded) $("controller-help-close").focus();
    else button.focus();
}

// Abre o guia de controles (logo após o boot)
function openControllerHelp() {
    const button = $("controller-help-toggle");
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-label", "Ocultar controles");
    $("controller-help").classList.remove("hidden");
    $("controller-help-close").focus();
}

function closeControllerHelp() {
    const panel = $("controller-help");
    const wasOpen = !panel.classList.contains("hidden");

    if (!wasOpen) return false;
    panel.classList.add("hidden");
    $("controller-help-toggle").setAttribute("aria-expanded", "false");
    $("controller-help-toggle").setAttribute("aria-label", "Mostrar controles");
    $("controller-help-toggle").focus();
    return true;
}

// LIGAÇÕES ENTRE MÓDULOS

setSceneUIRenderer(() => {
    updateBlindfoldButton();
    updateSceneActions();
});

setOpenableItems({
    "identidade": { hint: "Abrir", action: openDocumentViewer },
    "livro": { hint: "Ler", action: openBookReader }
});

setOnGameStarted(openControllerHelp);
initReaders({ onBookClosed: handleBookClosed });
initSafePanel({ getCode: safeCode, onUnlock: unlockSafe, onHint: requestSafeHint });
initObjectives();
initNotifications();
setupUiSounds();
updateBlindfoldButton();
initGamepad();


// EVENTOS

const clicks = {
    "start-button": () => crtTransition(boot),
    "restart-button": restartGame,
    "chapter-end-restart": restartGame,
    "blindfold-button": toggleBlindfold,
    "inventory-toggle": toggleInventory,
    "inventory-close": toggleInventory,
    "save-button": saveGame,
    "pause-button": togglePause,
    "resume-button": togglePause,
    "pause-restart-button": restartGame,
    "controller-help-toggle": toggleControllerHelp,
    "controller-help-close": closeControllerHelp
};

Object.entries(clicks).forEach(([id, handler]) => {
    $(id).addEventListener("click", handler);
});

$("controller-help").addEventListener("click", event => {
    if (event.target === event.currentTarget) closeControllerHelp();
});

const MODAL_LAYERS = [
    "controller-help",
    "document-viewer",
    "book-reader",
    "safe-panel",
    "inventory",
    "objectives",
    "pause-menu",
    "dialogue",
    "loading-screen"
];

function getVisibleModal() {
    return MODAL_LAYERS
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

document.addEventListener("keydown", event => {
    if (event.key !== "Tab") return;

    const modal = getVisibleModal();
    if (!modal) return;

    const controls = [...modal.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])"
    )].filter(control => control.getClientRects().length > 0 &&
        getComputedStyle(control).visibility !== "hidden");
    if (!controls.length) {
        event.preventDefault();
        return;
    }

    const currentIndex = controls.indexOf(document.activeElement);
    if (currentIndex === -1) {
        event.preventDefault();
        controls[event.shiftKey ? controls.length - 1 : 0].focus();
    } else if (event.shiftKey && currentIndex === 0) {
        event.preventDefault();
        controls[controls.length - 1].focus();
    } else if (!event.shiftKey && currentIndex === controls.length - 1) {
        event.preventDefault();
        controls[0].focus();
    }
}, true);

// Espaço completa a fala atual ou avança; fora do diálogo, pula o boot.
document.addEventListener("keydown", (event) => {
    if (event.code !== "Space" || event.repeat) return;
    if (event.target.closest?.("input, textarea")) return;

    event.preventDefault();
    if (isDialogueOpen()) {
        advanceDialogue();
        return;
    }
    if (skipTyping()) return;
    skipBoot();
});


// Esc: fecha uma camada por vez, da mais alta para a mais baixa.
// Os leitores tratam o próprio Esc; aqui ficam o cofre, a pausa,
// o inventário e os objetivos, uma camada por vez.
const SELF_CLOSING_LAYERS = ["document-viewer", "book-reader"];

document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;

    if (closeControllerHelp()) {
        event.preventDefault();
        return;
    }

    if (SELF_CLOSING_LAYERS.some(id => !$(id).classList.contains("hidden"))) return;

    if (!$("safe-panel").classList.contains("hidden")) {
        event.preventDefault();
        closeSafePanel();
        return;
    }

    if (state.isPaused) {
        event.preventDefault();
        togglePause();
        return;
    }

    if (closeInventory() || closeObjectives()) {
        event.preventDefault();
        playUiSound("popupClose");
        return;
    }

    // Sem painéis abertos: volta ao quarto nas cenas que têm essa opção
    const backToRoom = getBackToRoomAction();
    if (backToRoom && !isInteractionBlocked() && !$("interface").classList.contains("hidden")) {
        event.preventDefault();
        backToRoom.click();
    }
}, true); // captura: decide antes dos handlers que fecham os leitores e o cofre

// API mínima para a camada HTML e para futuras telas de menu.
window.startBoot = boot;
window.startGame = startGame;
