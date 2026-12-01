// AÇÕES DE CADA CENÁRIO
// Cada cenário retorna a lista de botões [rótulo, ação] conforme o estado.
import { state } from "../core/state.js";
import { $ } from "../core/utils.js";
import { hasItem } from "../ui/inventory.js";
import { openSafePanel } from "../ui/safe.js";
import { loadScene, isInteractionBlocked } from "./scene-loader.js";
import { examineDebris, collectWood, goToGates, returnToGates, examineTools, collectTools } from "./outside.js";
import {
    examineWindow, coverWindows, collectKey, examineCabinet, examinePicture,
    removePicture, goToSafe, collectBook, exploreCity
} from "./house.js";

const go = (sceneName) => () => loadScene(sceneName);

const HOTSPOT_POSITIONS = {
    beach: {
        "Examinar destroços": [20, 62, 20, 29],
        "Coletar madeira": [75, 67, 13, 24],
        "Ir para os portões": [39, 38, 22, 56]
    },
    houseFront: {
        "Coletar ferramentas": [27, 72, 14, 24],
        "Examinar ferramentas": [27, 72, 14, 24]
    },
    quarto: {
        "Examinar quadro": [44, 6, 10.5, 13],
        "Examinar espelho": [26.5, 7, 13.5, 15],
        "Examinar armário": [76, 25, 17, 15.5],
        "Examinar janelas": [77, 10, 17, 15]
    },
    quadroZoom: {
        "Remover o quadro": [36, 11, 30, 74],
        "Acessar cofre": [36, 11, 30, 74]
    },
    cofre: {
        "Inserir senha": [37, 13, 27, 76]
    },
    cofreAberto: {
        "Pegar o livro": [37, 13, 30, 76]
    },
    mirror: {
        "Coletar chave": [45, 37, 9.5, 26]
    }
};

const TEXT_ACTIONS = new Set([
    "Entrar na casa",
    "Explorar a cidade",
    "Voltar aos portões",
    "Tapar as janelas",
    "Ir para os portões",
    "Voltar ao quarto"
]);

const INTERACTION_LAYERS = [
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

function prioritizeTextAction() {
    const waitForInteraction = () => {
        if (state.isGameOver || state.gameFinished) return;

        const modalIsOpen = INTERACTION_LAYERS.some(id =>
            !$(id).classList.contains("hidden")
        );
        if (isInteractionBlocked() || modalIsOpen) {
            requestAnimationFrame(waitForInteraction);
            return;
        }

        const button = $("scene-text-actions").querySelector(".scene-text-action");
        if (!button) return;

        document.dispatchEvent(new CustomEvent("scene-text-action-focused", {
            detail: { button }
        }));
    };

    requestAnimationFrame(waitForInteraction);
}

const SCENE_ACTIONS = {

    beach: (s) => [
        !s.debrisExamined && ["Examinar destroços", examineDebris],
        s.debrisExamined && !hasItem("madeira") && ["Coletar madeira", collectWood],
        s.hasBlindfold && ["Ir para os portões", goToGates]
    ],

    houseFront: (s) => [
        s.toolsExamined && (!s.hasHammer || !s.hasNails) && ["Coletar ferramentas", collectTools],
        ["Entrar na casa", go("quarto")],
        !s.toolsExamined && ["Examinar ferramentas", examineTools]
    ],

    quarto: (s) => [
        ["Examinar quadro", examinePicture],
        ["Examinar espelho", go("mirror")],
        ["Examinar armário", examineCabinet],
        ["Explorar a cidade", exploreCity],
        ["Voltar aos portões", returnToGates],
        !s.windowsCovered && ["Examinar janelas", examineWindow]
    ],

    quadroZoom: (s) => [
        !s.pictureExamined && ["Remover o quadro", removePicture],
        s.pictureExamined && ["Acessar cofre", goToSafe],
        ["Voltar ao quarto", go("quarto")]
    ],

    cofre: (s) => [
        ["Voltar ao quarto", go("quarto")],
        !s.safeOpen && ["Inserir senha", openSafePanel]
    ],

    cofreAberto: (s) => [
        !s.bookCollected && ["Pegar o livro", collectBook],
        ["Voltar ao quarto", go("quarto")]
    ],

    ww: (s) => [
        !s.windowsCovered && ["Tapar as janelas", coverWindows],
        ["Voltar ao quarto", go("quarto")]
    ],

    mirror: (s) => [
        !s.keyCollected && !s.blindfoldOn && ["Coletar chave", collectKey],
        ["Voltar ao quarto", go("quarto")]
    ]
};

function createActionButton(label, action, position) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;

    // Ações de texto: botões comuns na parte inferior (formato original).
    // As demais são áreas clicáveis invisíveis sobre o objeto no cenário.
    if (TEXT_ACTIONS.has(label)) {
        button.className = "scene-text-action";
    } else {
        button.className = "scene-hotspot";
        button.setAttribute("aria-label", label);
        button.style.left = `${position[0]}%`;
        button.style.top = `${position[1]}%`;
        button.style.width = `${position[2]}%`;
        button.style.height = `${position[3]}%`;
    }

    // Ignora cliques durante transição, diálogo, pausa ou game over
    button.addEventListener("click", () => {
        if (isInteractionBlocked()) return;
        action();
        if (label === "Coletar chave" && state.keyCollected) prioritizeTextAction();
    });

    return button;
}

// Botão "Voltar ao quarto" do cenário atual, se houver (usado pelo B / Esc).
export function getBackToRoomAction() {
    return [...$("scene-text-actions").querySelectorAll(".scene-text-action")]
        .find(button => button.textContent === "Voltar ao quarto") ?? null;
}

export function updateSceneActions() {
    const getActions = SCENE_ACTIONS[state.currentScene];
    const actions = getActions ? getActions(state).filter(Boolean) : [];
    const positions = HOTSPOT_POSITIONS[state.currentScene] ?? {};

    const buttons = actions.map(([label, action], index) =>
        createActionButton(label, action, positions[label] ?? [5 + index * 15, 82, 13, 14])
    );

    $("scene-actions").replaceChildren(...buttons.filter(button => button.matches(".scene-hotspot")));
    $("scene-text-actions").replaceChildren(...buttons.filter(button => button.matches(".scene-text-action")));
}
