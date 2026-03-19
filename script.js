const SLIDES_MANIFEST = "./assets/rendered-proposal-final/slides.json";
const LANDSCAPE_RATIO = 16 / 9;
const CONTROL_IDLE_MS = 2400;
const PRELOAD_CONCURRENCY = 3;

const app = document.getElementById("app");
const stage = document.getElementById("stage");
const canvasFrame = document.getElementById("canvasFrame");
const canvas = document.getElementById("pdfCanvas");
const statusLabel = document.getElementById("status");
const pageIndicator = document.getElementById("pageIndicator");
const fullscreenButton = document.getElementById("fullscreenButton");
const prevButton = document.getElementById("prevButton");
const nextButton = document.getElementById("nextButton");
const returnButton = document.getElementById("returnButton");
const tapPrev = document.getElementById("tapPrev");
const tapNext = document.getElementById("tapNext");
const context = canvas.getContext("2d", { alpha: false });
const returnTarget = getReturnTarget();

let slideDeck = [];
let currentSlideNumber = 1;
let controlTimer = null;
let layoutFrame = null;
let frameBox = { width: 0, height: 0 };
let currentImage = null;
let preloadActiveCount = 0;
let preloadQueue = [];

const imageCache = new Map();

function setStatus(message) {
    statusLabel.textContent = message;
}

function getReturnTarget() {
    const params = new URLSearchParams(window.location.search);
    const rawReturn = params.get("return");

    if (!rawReturn) {
        return "";
    }

    try {
        return new URL(rawReturn, window.location.href).toString();
    } catch (error) {
        console.warn("Ignoring invalid return URL:", rawReturn, error);
        return "";
    }
}

function updateControls() {
    const totalSlides = slideDeck.length;
    const canGoPrev = currentSlideNumber > 1;
    const canGoNext = totalSlides > 0 && currentSlideNumber < totalSlides;
    const shouldShowReturn = Boolean(returnTarget) && totalSlides > 0 && currentSlideNumber === totalSlides;

    prevButton.disabled = !canGoPrev;
    nextButton.disabled = !canGoNext;
    tapPrev.disabled = !canGoPrev;
    tapNext.disabled = !canGoNext;
    pageIndicator.textContent = totalSlides ? `${currentSlideNumber} / ${totalSlides}` : "0 / 0";
    returnButton.hidden = !shouldShowReturn;
}

function showControls() {
    document.body.classList.remove("controls-hidden");

    if (controlTimer) {
        clearTimeout(controlTimer);
    }

    controlTimer = window.setTimeout(() => {
        document.body.classList.add("controls-hidden");
    }, CONTROL_IDLE_MS);
}

function getViewportBox() {
    const viewport = window.visualViewport;

    return {
        width: Math.round(viewport ? viewport.width : window.innerWidth),
        height: Math.round(viewport ? viewport.height : window.innerHeight),
    };
}

function drawCurrentSlide() {
    if (!currentImage || !frameBox.width || !frameBox.height) {
        return;
    }

    const cssScale = Math.min(
        frameBox.width / currentImage.naturalWidth,
        frameBox.height / currentImage.naturalHeight
    );
    const cssWidth = Math.round(currentImage.naturalWidth * cssScale);
    const cssHeight = Math.round(currentImage.naturalHeight * cssScale);
    const pixelRatio = Math.max(window.devicePixelRatio || 1, 1);

    canvas.width = Math.round(cssWidth * pixelRatio);
    canvas.height = Math.round(cssHeight * pixelRatio);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, cssWidth, cssHeight);
    context.drawImage(currentImage, 0, 0, cssWidth, cssHeight);
}

function sizeStage() {
    const { width: viewportWidth, height: viewportHeight } = getViewportBox();
    const isPortrait = viewportHeight > viewportWidth;

    const appWidth = isPortrait ? viewportHeight : viewportWidth;
    const appHeight = isPortrait ? viewportWidth : viewportHeight;

    app.style.width = `${appWidth}px`;
    app.style.height = `${appHeight}px`;
    app.style.transform = isPortrait
        ? `translate(${viewportWidth}px, 0px) rotate(90deg)`
        : "none";

    const stageWidth = Math.min(appWidth, appHeight * LANDSCAPE_RATIO);
    const stageHeight = stageWidth / LANDSCAPE_RATIO;

    stage.style.width = `${stageWidth}px`;
    stage.style.height = `${stageHeight}px`;
    stage.style.left = `${(appWidth - stageWidth) / 2}px`;
    stage.style.top = `${(appHeight - stageHeight) / 2}px`;

    frameBox = {
        width: canvasFrame.clientWidth,
        height: canvasFrame.clientHeight,
    };

    drawCurrentSlide();
}

function requestLayout() {
    if (layoutFrame) {
        cancelAnimationFrame(layoutFrame);
    }

    layoutFrame = requestAnimationFrame(() => {
        layoutFrame = null;
        sizeStage();
    });
}

function loadImage(src) {
    if (imageCache.has(src)) {
        return imageCache.get(src);
    }

    const promise = new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`Unable to load slide image: ${src}`));
        image.src = src;
    });

    imageCache.set(src, promise);
    return promise;
}

function buildPreloadQueue() {
    const queuedSources = new Set();
    const plannedSlides = [];

    for (let index = currentSlideNumber; index < slideDeck.length; index += 1) {
        const slide = slideDeck[index];
        if (!slide || imageCache.has(slide.src) || queuedSources.has(slide.src)) {
            continue;
        }

        queuedSources.add(slide.src);
        plannedSlides.push(slide.src);
    }

    for (let index = currentSlideNumber - 2; index >= 0; index -= 1) {
        const slide = slideDeck[index];
        if (!slide || imageCache.has(slide.src) || queuedSources.has(slide.src)) {
            continue;
        }

        queuedSources.add(slide.src);
        plannedSlides.push(slide.src);
    }

    return plannedSlides;
}

function pumpPreloadQueue() {
    while (preloadActiveCount < PRELOAD_CONCURRENCY && preloadQueue.length > 0) {
        const src = preloadQueue.shift();

        if (!src || imageCache.has(src)) {
            continue;
        }

        preloadActiveCount += 1;

        loadImage(src)
            .catch((error) => {
                console.warn("Background preload failed:", error);
            })
            .finally(() => {
                preloadActiveCount -= 1;
                pumpPreloadQueue();
            });
    }
}

function scheduleSmartPreload() {
    preloadQueue = buildPreloadQueue();
    pumpPreloadQueue();
}

async function renderSlide(slideNumber) {
    const slide = slideDeck[slideNumber - 1];

    if (!slide) {
        return;
    }

    setStatus(`Loading slide ${slideNumber}...`);
    currentImage = await loadImage(slide.src);
    currentSlideNumber = slideNumber;
    drawCurrentSlide();
    updateControls();
    setStatus(`Slide ${slideNumber} of ${slideDeck.length}`);
    scheduleSmartPreload();
}

async function goToSlide(slideNumber) {
    const boundedSlide = Math.min(Math.max(slideNumber, 1), slideDeck.length);

    if (!slideDeck.length) {
        return;
    }

    if (boundedSlide === currentSlideNumber && currentImage) {
        showControls();
        return;
    }

    await renderSlide(boundedSlide);
    showControls();
}

async function openFullscreen() {
    showControls();

    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        try {
            await document.documentElement.requestFullscreen({ navigationUI: "hide" });
        } catch (error) {
            setStatus("Fullscreen is limited by this browser. Viewer is still active.");
        }
    }
}

async function loadSlides() {
    setStatus("Loading slide deck...");

    const response = await fetch(SLIDES_MANIFEST, { cache: "no-store" });
    if (!response.ok) {
        throw new Error(`Unable to load slide manifest: ${response.status}`);
    }

    const manifest = await response.json();
    slideDeck = manifest.slides || [];

    updateControls();
    requestLayout();
    await renderSlide(1);
    showControls();
}

function bindEvents() {
    prevButton.addEventListener("click", () => {
        void goToSlide(currentSlideNumber - 1);
    });

    nextButton.addEventListener("click", () => {
        void goToSlide(currentSlideNumber + 1);
    });

    tapPrev.addEventListener("click", () => {
        void goToSlide(currentSlideNumber - 1);
    });

    tapNext.addEventListener("click", () => {
        void goToSlide(currentSlideNumber + 1);
    });

    fullscreenButton.addEventListener("click", () => {
        void openFullscreen();
    });

    returnButton.addEventListener("click", () => {
        if (!returnTarget) {
            return;
        }

        window.location.href = returnTarget;
    });

    stage.addEventListener("pointerdown", showControls, { passive: true });
    window.addEventListener("resize", requestLayout);
    window.addEventListener("orientationchange", requestLayout);
    window.visualViewport?.addEventListener("resize", requestLayout);

    window.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft") {
            void goToSlide(currentSlideNumber - 1);
        } else if (event.key === "ArrowRight" || event.key === " ") {
            event.preventDefault();
            void goToSlide(currentSlideNumber + 1);
        }
    });

    document.addEventListener("fullscreenchange", showControls);
}

async function init() {
    bindEvents();
    updateControls();
    requestLayout();

    try {
        await loadSlides();
    } catch (error) {
        console.error(error);
        setStatus("Unable to load local slide images");
    }
}

void init();
