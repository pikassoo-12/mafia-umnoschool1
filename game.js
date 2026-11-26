import { auth as hostAuth, db as hostDb } from "./firebase.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

import {
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    signInAnonymously,
    initializeAuth,
    browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import {
    getDatabase,
    ref,
    onValue,
    runTransaction,
    set,
    get,
    update,
    push,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

// Изолируем авторизацию игрока от авторизации ведущего.
const isPlayerPage = Boolean(document.getElementById("joinForm"));
const playerApp = isPlayerPage
    ? initializeApp(hostAuth.app.options, "mafia-player")
    : null;
const auth = playerApp
    ? initializeAuth(playerApp, { persistence: browserSessionPersistence })
    : hostAuth;
const db = playerApp ? getDatabase(playerApp) : hostDb;

const HOST_UID = "uNweiZeOoOaxVeYPghLMRQFNC0f2";

const loginPanel = document.getElementById("loginPanel");
const hostDashboard = document.getElementById("hostDashboard");
const loginForm = document.getElementById("hostLoginForm");
const loginError = document.getElementById("loginError");
const loginButton = document.getElementById("loginButton");

// ========================================
// АВТОРИЗАЦИЯ ВЕДУЩЕГО
// ========================================

if (loginForm) {

    loginForm.addEventListener("submit", async (event) => {

        event.preventDefault();

        const email = document.getElementById("hostEmail").value.trim();
        const password = document.getElementById("hostPassword").value;

        loginError.textContent = "";
        loginButton.disabled = true;
        loginButton.textContent = "Выполняется вход...";

        try {

            const result = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            if (result.user.uid !== HOST_UID) {

                await signOut(auth);

                loginError.textContent =
                    "У вас нет прав ведущего.";

            }

        } catch (error) {

            console.error(error);

            loginError.textContent =
                "Не удалось войти. Проверьте почту, пароль и подключение к интернету.";

        } finally {

            loginButton.disabled = false;
            loginButton.textContent = "Войти в кабинет →";

        }

    });

    onAuthStateChanged(auth, (user) => {

        if (user && user.uid === HOST_UID) {

            loginPanel.hidden = true;
            hostDashboard.hidden = false;

        } else {

            loginPanel.hidden = false;
            hostDashboard.hidden = true;

        }

    });

}

// ========================================
// СОЗДАНИЕ ИГРОВОЙ КОМНАТЫ
// ========================================

let currentRoom = null;
let gameStarted = false;
let hostRoles = {};
let unsubscribePlayers = null;

const createRoomButton =
    document.getElementById("createRoom");

if (createRoomButton) {

    createRoomButton.addEventListener("click", async () => {

        if (!auth.currentUser || auth.currentUser.uid !== HOST_UID) {

            alert("У вас нет прав ведущего.");
            return;

        }

        createRoomButton.disabled = true;
        createRoomButton.textContent = "Создаём комнату...";

        try {

            let roomCode = null;

            for (let attempt = 0; attempt < 10; attempt++) {

                const code = String(
                    Math.floor(1000 + Math.random() * 9000)
                );

                const result = await runTransaction(
                    ref(db, "rooms/" + code),

                    (existingRoom) => {

                        if (existingRoom !== null) {
                            return;
                        }

                        return {

                            hostId: auth.currentUser.uid,
                            createdAt: Date.now(),

                            state: {

                                phase: "waiting",
                                round: 0,
                                status: "waiting"

                            }

                        };

                    }

                );

                if (result.committed) {

                    roomCode = code;
                    break;

                }

            }

            if (!roomCode) {

                throw new Error(
                    "Не удалось подобрать код комнаты"
                );

            }

            currentRoom = roomCode;
            localStorage.setItem("mafiaHostRoom", roomCode);
            gameStarted = false;
hostRoles = {};

document.getElementById("copyRoomCode").disabled = false;

document.getElementById("copyInviteLink").disabled = false;

document.getElementById("newGame").hidden = true;

document.getElementById("startGame").textContent =
    "Распределить роли и начать игру";

document.getElementById("startGame").disabled = true;

document.getElementById("phaseIcon").textContent = "🕰️";

document.getElementById("eventLog").replaceChildren();

            document.getElementById("roomCode").textContent =
                roomCode;

            document.getElementById("gameStatus").textContent =
                "Комната создана";

            document.getElementById("phaseTitle").textContent =
                "Ожидание игроков";

            document.getElementById("phaseDescription").textContent =
                "Сообщите участникам код комнаты: " + roomCode;

            createRoomButton.textContent = "Комната создана";

            addLog("Создана игровая комната № " + roomCode);

            watchPlayers(roomCode);
watchHostState(roomCode);
watchHostNightActions(roomCode);
watchHostVotes(roomCode);
watchGameLogs(roomCode);

        } catch (error) {

            console.error(error);

            alert("Ошибка создания комнаты: " + error.message);

            createRoomButton.disabled = false;
            createRoomButton.textContent = "Создать комнату";

        }

    });

}

// ========================================
// ОТСЛЕЖИВАНИЕ УЧАСТНИКОВ
// ========================================

function watchPlayers(roomCode) {

    if (unsubscribePlayers) {

        unsubscribePlayers();

    }

    const playersRef = ref(
        db,
        "rooms/" + roomCode + "/players"
    );

    unsubscribePlayers = onValue(playersRef, (snapshot) => {

        const players = snapshot.val() || {};
        const playerArray = Object.entries(players);

        const aliveCount = playerArray.filter(
    ([uid, player]) => player.alive === true
).length;

document.getElementById("playerCount").textContent =
    aliveCount + " / " + playerArray.length;

        const playersList =
            document.getElementById("playersList");

        playersList.replaceChildren();

        if (playerArray.length === 0) {

            const empty = document.createElement("p");

            empty.className = "empty-state";

            empty.textContent = "Пока никто не подключился";

            playersList.appendChild(empty);

        } else {

            playerArray.forEach(([id, player], index) => {

                const item = document.createElement("div");

                item.className = "player-item";

                item.textContent =
                    "👤 " + (index + 1) + ". " + player.name +
                    (hostRoles[id]
                        ? " — " + ROLE_INFO[hostRoles[id]].name
                        : "");
if (!player.alive) {

    item.style.opacity = "0.4";

    item.style.textDecoration = "line-through";

    item.textContent += " — Выбыл";

}
                playersList.appendChild(item);

            });

        }

        document.getElementById("startGame").disabled =
            playerArray.length < 4 || gameStarted;

    }, (error) => {
        console.error("Ошибка чтения участников ведущим:", error);
        document.getElementById("startGame").disabled = true;
        document.getElementById("playersList").textContent =
            "Ошибка получения участников: " + error.message;
    });

}

// ========================================
// СОХРАНЕНИЕ ЖУРНАЛА В FIREBASE
// ========================================

async function addLog(message) {

    if (!currentRoom) return;

    if (auth.currentUser?.uid !== HOST_UID) return;

    const roomCode = currentRoom;

    try {

        await push(

            ref(db, "rooms/" + roomCode + "/logs"),

            {
                message: String(message),
                timestamp: serverTimestamp()
            }

        );

    } catch (error) {

        console.error(
            "Ошибка сохранения журнала:",
            error
        );

        if (currentRoom !== roomCode) return;

        const eventLog =
            document.getElementById("eventLog");

        if (eventLog) {

            const entry = document.createElement("p");

            entry.textContent =
                "⚠ Не удалось сохранить: " + message;

            eventLog.prepend(entry);

        }

    }

}


// ========================================
// ЗАГРУЗКА ЖУРНАЛА СОБЫТИЙ
// ========================================

let unsubscribeLogs = null;

function watchGameLogs(code) {

    if (unsubscribeLogs) {

        unsubscribeLogs();

    }

    const eventLog =
        document.getElementById("eventLog");

    if (!eventLog) return;

    const logsRef = ref(
        db,
        "rooms/" + code + "/logs"
    );

    unsubscribeLogs = onValue(

        logsRef,

        snapshot => {

            if (currentRoom !== code) return;

            const logs = Object.values(
                snapshot.val() || {}
            );

            logs.sort(
                (a, b) => b.timestamp - a.timestamp
            );

            eventLog.replaceChildren();

            if (logs.length === 0) {

                const empty = document.createElement("p");

                empty.className = "empty-state";

                empty.textContent =
                    "Пока нет игровых событий.";

                eventLog.appendChild(empty);

                return;

            }

            logs.forEach(log => {

                const entry = document.createElement("p");

                entry.className = "game-log-entry";

                const time = document.createElement("span");

                time.className = "game-log-time";

                time.textContent =
                    new Date(log.timestamp)
                        .toLocaleTimeString("ru-RU");

                const message = document.createElement("span");

                message.className = "game-log-message";

                message.textContent = log.message;

                entry.append(time, message);

                eventLog.appendChild(entry);

            });

        },

        error => {

            console.error(
                "Ошибка загрузки журнала:",
                error
            );

            eventLog.textContent =
                "Не удалось загрузить журнал событий.";

        }

    );

}

// ========================================
// КАБИНЕТ ИГРОКА
// ========================================

const joinForm = document.getElementById("joinForm");

let playerRoom = null;
let playerUID = null;
let playerNickname = null;

if (joinForm) {

    joinForm.addEventListener("submit", async (event) => {

        event.preventDefault();

        const name = document
            .getElementById("playerName").value.trim();

        const code = document
            .getElementById("roomInput").value.trim();

        const errorMessage =
            document.getElementById("joinError");

        const joinButton =
            joinForm.querySelector("button");

        errorMessage.textContent = "";

        if (!name || name.length > 25) {

            errorMessage.textContent =
                "Введите корректное имя.";

            return;

        }

        if (!/^\d{4}$/.test(code)) {

            errorMessage.textContent =
                "Введите код из 4 цифр.";

            return;

        }

        joinButton.disabled = true;
        joinButton.textContent = "Подключение...";

        try {

            // Отдельная авторизация игрока

            await auth.authStateReady();

            if (auth.currentUser && !auth.currentUser.isAnonymous) {

                await signOut(auth);

            }

            const user = auth.currentUser ||
                (await signInAnonymously(auth)).user;

            playerUID = user.uid;

            // Подключение к игровой комнате

            const playerRef = ref(
                db,
                "rooms/" + code + "/players/" + playerUID
            );

            await set(playerRef, {

                name: name,
                alive: true

            });

            playerRoom = code;
            playerNickname = name;
            sessionStorage.setItem("mafiaRoom", code);

            // Открываем экран ожидания

            document.getElementById("joinScreen").hidden = true;

            document.getElementById("waitingScreen").hidden = false;

            document.getElementById("welcomePlayer").textContent =
                name + ", ты успешно подключился!";

            document.getElementById("currentRoom").textContent =
                code;

            watchRoomPlayers(code);
            watchRoomState(code);
            watchOwnRole(code);
            watchNightActions(code);
            watchMyVote(code);

        } catch (error) {

            console.error(error);

            errorMessage.textContent =
                "Не удалось подключиться. Проверь код комнаты или уточни у ведущего, открыта ли игра.";

        } finally {

            joinButton.disabled = false;

            joinButton.textContent =
                "Присоединиться к игре →";

        }

    });

}

// ========================================
// СПИСОК УЧАСТНИКОВ КОМНАТЫ
// ========================================

function watchRoomPlayers(code) {

    const playersRef = ref(
        db,
        "rooms/" + code + "/players"
    );

    onValue(playersRef, (snapshot) => {

        const players = snapshot.val() || {};

        const waitingList =
            document.getElementById("waitingPlayers");

        const gameList =
            document.getElementById("gamePlayers");

        waitingList.replaceChildren();
        gameList.replaceChildren();

        Object.entries(players).forEach(([uid, player]) => {

            const item = document.createElement("div");

            item.className = "player-item";

            item.textContent =
                "👤 " + player.name +
                (uid === playerUID ? " (Ты)" : "");

            waitingList.appendChild(item);

            const gameItem = item.cloneNode(true);

            if (!player.alive) {

                gameItem.style.opacity = "0.4";

                gameItem.textContent += " — выбыл";

            }

            gameList.appendChild(gameItem);

        });

    });

}

// ========================================
// ОТСЛЕЖИВАНИЕ СОСТОЯНИЯ ИГРЫ
// ========================================

function watchRoomState(code) {

    const stateRef = ref(
        db,
        "rooms/" + code + "/state"
    );

    onValue(stateRef, snapshot => {

        const state = snapshot.val();

        if (!state) return;
        handlePhaseSound(state, code);
        updateGameVisuals(state, code);

        document.getElementById("waitingScreen").hidden =
            state.phase !== "waiting";

        document.getElementById("gameScreen").hidden =
            state.phase === "waiting" ||
            state.phase === "finished";

        document.getElementById("resultScreen").hidden =
            state.phase !== "finished";

        if (state.phase === "finished") {
            showFinalRoles(code);

    const title =
        document.getElementById("winnerTitle");

    const description =
        document.getElementById("winnerDescription");

    if (state.winner === "mafia") {

        title.textContent =
            "🎩 Мафия победила!";

        description.textContent =
            "Мафия захватила город. " +
            "Мирные жители не смогли её остановить.";

    } else if (state.winner === "citizens") {

        title.textContent =
            "🏆 Мирные жители победили!";

        description.textContent =
            "Вся мафия разоблачена. " +
            "В городе снова спокойно!";

    } else {

        title.textContent =
            "🏁 Игра завершена!";

        description.textContent =
            "Ведущий завершил игру.";

    }

}

        const phase = PHASE_INFO[state.phase];

        if (phase) {

            document.getElementById("playerPhaseIcon")
                .textContent = phase.icon;

            document.getElementById("playerPhaseTitle")
                .textContent = phase.title;

            let phaseMessage = phase.description;

if (
    state.phase === "day" &&
    state.nightAnnouncement
) {

    phaseMessage = state.nightAnnouncement;

}

if (
    state.phase === "night" &&
    state.voteAnnouncement
) {

    phaseMessage =
        state.voteAnnouncement +
        " 🌙 Наступила новая ночь.";

}

document.getElementById("playerPhaseDescription").textContent =
    phaseMessage;

        }

        document.getElementById("playerRound")
            .textContent = "Раунд " + (state.round || 0);

        document.getElementById("displayName")
            .textContent = playerNickname;

        startSyncedTimer(
            state.timerEnd || 0,
            "playerTimer"
        );

    }, error => console.error(error));

}

// ========================================
// СЕКРЕТНЫЕ РОЛИ
// ========================================

const ROLE_INFO = {

    mafia: {

        name: "Мафия",

        icon: "🎩",

        description:
            "Ночью выбираешь участника для исключения."

    },

    detective: {

        name: "Комиссар",

        icon: "🕵️",

        description:
            "Ночью проверяешь одного игрока."

    },

    doctor: {

        name: "Доктор",

        icon: "🩺",

        description:
            "Ночью выбираешь участника для спасения."

    },

    citizen: {

        name: "Мирный житель",

        icon: "👤",

        description:
            "Обсуждай подозрения и голосуй днём."

    }

};

// ========================================
// АВТОМАТИЧЕСКОЕ РАСПРЕДЕЛЕНИЕ РОЛЕЙ
// ========================================

const startButton = document.getElementById("startGame");

if (startButton) {

    startButton.addEventListener("click", async () => {

        if (
            !currentRoom ||
            gameStarted ||
            auth.currentUser?.uid !== HOST_UID
        ) return;

        startButton.disabled = true;
        startButton.textContent = "Распределяем роли...";

        try {

            const roomRef = ref(db, "rooms/" + currentRoom);

            // Получаем актуальные данные комнаты
            const snapshot = await get(roomRef);

            if (!snapshot.exists()) {
                throw new Error("Комната не найдена.");
            }

            const room = snapshot.val();

            if (room.state?.phase !== "waiting") {
                throw new Error("Игра уже началась.");
            }

            const ids = Object.keys(room.players || {});

            if (ids.length < 4) {
                throw new Error(
                    "Недостаточно игроков: " + ids.length
                );
            }

            const count = ids.length;

            const mafiaCount = count < 7
                ? 1
                : Math.max(2, Math.floor(count / 5));

            const roles = [
                ...Array(mafiaCount).fill("mafia"),
                "detective"
            ];

            if (count >= 5) {
                roles.push("doctor");
            }

            while (roles.length < count) {
                roles.push("citizen");
            }

            // Перемешиваем роли

            for (let i = roles.length - 1; i > 0; i--) {

                const j = Math.floor(
                    Math.random() * (i + 1)
                );

                [roles[i], roles[j]] =
                    [roles[j], roles[i]];
            }

            const assignedRoles = Object.fromEntries(
                ids.map((id, i) => [id, roles[i]])
            );

            // Запускаем игру через транзакцию

            const result = await runTransaction(
                roomRef,
                current => {

                    if (!current) {
                        current = room;
                    }

                    if (current.state?.phase !== "waiting") {
                        return;
                    }

                    const currentIds = Object.keys(
                        current.players || {}
                    );

                    if (
                        currentIds.length !== ids.length ||
                        !currentIds.every(id =>
                            ids.includes(id)
                        )
                    ) {
                        return;
                    }

                    return {
                        ...current,

                        roles: assignedRoles,

                        state: {
                            ...current.state,
                            phase: "night",
                            round: 1,
                            status: "playing"
                        }
                    };
                }
            );

            if (!result.committed) {
                throw new Error(
                    "Состав комнаты изменился. Попробуйте ещё раз."
                );
            }

            gameStarted = true;
            hostRoles = result.snapshot.val().roles;

            watchPlayers(currentRoom);

            document.getElementById("roundNumber").textContent =
                "1";

            document.getElementById("gameStatus").textContent =
                "Игра началась";

            document.getElementById("phaseIcon").textContent =
                "🌙";

            document.getElementById("phaseTitle").textContent =
                "Город засыпает";

            document.getElementById("phaseDescription").textContent =
                "Первая ночь. Роли распределены.";

            startButton.textContent =
                "Роли распределены";

            addLog(
                "Игра началась. Роли распределены."
            );

        } catch (error) {

            console.error("Ошибка запуска игры:", error);

            alert(
                "Не удалось начать игру: " + error.message
            );

            startButton.disabled = false;

            startButton.textContent =
                "Распределить роли и начать игру";
        }

    });

}

// ========================================
// ПОЛУЧЕНИЕ СЕКРЕТНОЙ РОЛИ ИГРОКА
// ========================================

function watchOwnRole(code) {

    onValue(

        ref(
            db,
            "rooms/" + code + "/roles/" + playerUID
        ),

        snapshot => {

            const role = ROLE_INFO[snapshot.val()];

            if (!role) return;
            const roleIcon = document.getElementById("roleIcon");

roleIcon.classList.remove("role-reveal");

void roleIcon.offsetWidth;

roleIcon.classList.add("role-reveal");

            document.getElementById("roleIcon").textContent =
                role.icon;

            document.getElementById("roleName").textContent =
                role.name;

            document.getElementById("roleDescription").textContent =
                role.description;

        },

        error => console.error(
            "Ошибка чтения роли",
            error
        )

    );

}
// ========================================
// УПРАВЛЕНИЕ ФАЗАМИ ИГРЫ
// ========================================

const PHASE_INFO = {

    night: {
        icon: "🌙",
        title: "Город засыпает",
        description: "Наступила ночь."
    },

    day: {
        icon: "☀️",
        title: "Город просыпается",
        description: "Обсудите свои подозрения."
    },

    vote: {
        icon: "🗳️",
        title: "Голосование",
        description: "Время выбрать подозреваемого."
    },

    finished: {
        icon: "🏆",
        title: "Игра завершена",
        description: "Спасибо за участие!"
    }

};

let hostStateUnsubscribe = null;

function watchHostState(code) {

    if (hostStateUnsubscribe) {
        hostStateUnsubscribe();
    }

    hostStateUnsubscribe = onValue(

        ref(db, "rooms/" + code + "/state"),

        snapshot => {

            const state = snapshot.val();

            if (!state) return;
            handlePhaseSound(state, code);
            document.getElementById("newGame").hidden =
    state.phase !== "finished";

            const phase = PHASE_INFO[state.phase];

            if (phase) {

                document.getElementById("phaseIcon")
                    .textContent = phase.icon;

                document.getElementById("phaseTitle")
                    .textContent = phase.title;

                document.getElementById("phaseDescription")
                    .textContent = phase.description;

            }

            document.getElementById("roundNumber")
                .textContent = state.round || 0;

            document.getElementById("gameStatus")
                .textContent = state.phase === "finished"
                    ? "Игра завершена"
                    : state.phase === "waiting"
                    ? "Ожидание игроков"
                    : "Игра продолжается";

            const active = state.status === "playing";

            document.getElementById("nightButton").disabled = true;
             

            document.getElementById("dayButton").disabled =
    !active || state.phase !== "night";

            document.getElementById("voteButton").disabled =
                !active || state.phase !== "day";

            document.getElementById("timerButton").disabled =
                !active;

            document.getElementById("nextRound").disabled =
                !active || state.phase !== "vote";

            document.getElementById("endGame").disabled =
                !active;

            startSyncedTimer(
                state.timerEnd || 0,
                "timerDisplay"
            );

        },

        error => console.error(error)

    );

}

// ========================================
// СМЕНА ФАЗЫ
// ========================================

async function changePhase(phase) {

    if (
        !currentRoom ||
        auth.currentUser?.uid !== HOST_UID
    ) return;

    try {

        const result = await runTransaction(

            ref(db, "rooms/" + currentRoom + "/state"),

            state => {

                if (!state || state.status !== "playing") {
                    return;
                }

                return {
                    ...state,
                    phase: phase,
                    timerEnd: 0,
                    status: phase === "finished"
                        ? "finished"
                        : "playing"
                };

            }

        );

        if (!result.committed) return;

        addLog(PHASE_INFO[phase].title);

    } catch (error) {

        console.error(error);
        alert("Ошибка: " + error.message);

    }

}

// ========================================
// КНОПКИ ВЕДУЩЕГО
// ========================================

document.getElementById("nightButton")
    ?.addEventListener("click", () => {

        changePhase("night");

    });

document.getElementById("dayButton")
    ?.addEventListener("click", () => {

       resolveNight();

    });

document.getElementById("voteButton")
    ?.addEventListener("click", () => {

        changePhase("vote");

    });

// ========================================
// СЛЕДУЮЩИЙ РАУНД
// ========================================

document.getElementById("nextRound")
    ?.addEventListener("click", async () => {

        const confirmed = await showMafiaModal({

    title: "Следующий раунд",

    message:
        "Голосование будет завершено. " +
        "Мы подведём итоги, после чего город снова погрузится в ночь.",

    type: "question",

    confirmMode: true,

    okText: "Начать раунд",

    cancelText: "Отмена"

});

        if (!confirmed) return;

        await resolveVoting();

    });

// ========================================
// ЗАВЕРШЕНИЕ ИГРЫ
// ========================================

document.getElementById("endGame")
    ?.addEventListener("click", async () => {

        if (!currentRoom) return;

        const confirmed = await showMafiaModal({

    title: "Завершить игру?",

    message:
        "Текущая партия будет завершена, " +
        "а секретные роли участников раскрыты.",

    type: "question",

    confirmMode: true,

    okText: "Завершить",

    cancelText: "Продолжить игру"

});

        if (!confirmed) return;

        await changePhase("finished");

    });

// ========================================
// СИНХРОННЫЙ ТАЙМЕР
// ========================================

let serverTimeOffset = 0;

onValue(

    ref(db, ".info/serverTimeOffset"),

    snapshot => {

        serverTimeOffset = snapshot.val() || 0;

    }

);

let syncedTimerInterval = null;

function startSyncedTimer(endTime, elementId) {

    clearInterval(syncedTimerInterval);

    const display = document.getElementById(elementId);

    if (!display) return;

    let previousSoundSecond = null;

    function tick() {

        const now = Date.now() + serverTimeOffset;

        const remaining = Math.max(
            0,
            Math.ceil((endTime - now) / 1000)
        );

        const minutes = String(
            Math.floor(remaining / 60)
        ).padStart(2, "0");

        const seconds = String(
            remaining % 60
        ).padStart(2, "0");

        display.textContent = minutes + ":" + seconds;

        display.classList.toggle(
            "timer-danger",
            remaining > 0 && remaining <= 5
        );

        // Звук последних пяти секунд

        if (
            remaining >= 1 &&
            remaining <= 5 &&
            remaining !== previousSoundSecond
        ) {

            playGameSound("tick");

        }

        // Звук окончания таймера

        if (
            remaining === 0 &&
            previousSoundSecond !== null &&
            previousSoundSecond > 0
        ) {

            playGameSound("timeout");

        }

        previousSoundSecond = remaining;

        if (remaining === 0) {

            clearInterval(syncedTimerInterval);

        }

    }

    tick();

    if (endTime > Date.now() + serverTimeOffset) {

        syncedTimerInterval = setInterval(tick, 250);

    }

}

// ========================================
// ЗАПУСК ТАЙМЕРА ВЕДУЩИМ
// ========================================

document.getElementById("timerButton")
    ?.addEventListener("click", async () => {

        if (
            !currentRoom ||
            auth.currentUser?.uid !== HOST_UID
        ) return;

        const answer = await showMafiaModal({

    title: "Настройка таймера",

    message:
        "Введите время в секундах: 30, 60, 90 или 120.",

    type: "timer",

    inputMode: true,

    defaultValue: "60",

    okText: "Запустить",

    cancelText: "Отмена"

});

        if (answer === null) return;

        const seconds = Number(answer);

        if (![30, 60, 90, 120].includes(seconds)) {

            alert("Выберите 30, 60, 90 или 120 секунд.");

            return;

        }

        try {

            const result = await runTransaction(

                ref(db, "rooms/" + currentRoom + "/state"),

                state => {

                    if (!state || state.status !== "playing") {
                        return;
                    }

                    return {
                        ...state,
                        timerEnd: Date.now() +
                            serverTimeOffset +
                            seconds * 1000
                    };

                }

            );

            if (result.committed) {

                addLog(
                    "Запущен таймер на " + seconds + " сек."
                );

            }

        } catch (error) {

            alert("Ошибка таймера: " + error.message);

        }

    });

    // ========================================
// НОЧНЫЕ ДЕЙСТВИЯ ИГРОКОВ
// ========================================

let myNightRole = null;
let nightState = null;
let nightPlayers = {};
let submittedNightAction = null;
let nightResult = null;

function watchNightActions(code) {

    const path = "rooms/" + code;

    onValue(
        ref(db, path + "/roles/" + playerUID),
        snapshot => {
            myNightRole = snapshot.val();
            renderNightActions();
        }
    );

    onValue(
        ref(db, path + "/players"),
        snapshot => {
            nightPlayers = snapshot.val() || {};
            renderNightActions();
        }
    );

    onValue(
        ref(db, path + "/state"),
        snapshot => {
            nightState = snapshot.val();
            renderNightActions();
        }
    );

    onValue(
        ref(db, path + "/nightActions/" + playerUID),
        snapshot => {
            submittedNightAction = snapshot.val();
            renderNightActions();
        }
    );

    onValue(
        ref(db, path + "/nightResults/" + playerUID),
        snapshot => {
            nightResult = snapshot.val();
            renderNightActions();
        }
    );

}

function renderNightActions() {

    const area = document.getElementById("actionArea");
    const title = document.getElementById("actionTitle");

    if (!area || !title || !nightState || !myNightRole) {
        return;
    }

    area.replaceChildren();

    function message(text) {

        const p = document.createElement("p");
        p.className = "empty-state";
        p.textContent = text;
        area.appendChild(p);

    }

    title.textContent = "Твои действия";

    if (nightPlayers[playerUID]?.alive !== true) {

        message("Ты выбыл из игры. Наблюдай за городом.");
        return;

    }

    if (
        nightResult &&
        nightResult.round === nightState.round &&
        myNightRole === "detective"
    ) {

        const name =
            nightPlayers[nightResult.target]?.name ||
            "Игрок";

        message(
            "Результат проверки: " + name +
            (nightResult.isMafia
                ? " — Мафия!"
                : " — Не мафия.")
        );

    }

    if (nightState.phase === "vote") {

    renderVoting();

    return;

}

if (nightState.phase !== "night") {

    message("Ожидай дальнейших указаний ведущего.");

    return;

}

    

    if (myNightRole === "citizen") {

        message("Город спит. Ожидай наступления дня.");
        return;

    }

    if (
        submittedNightAction &&
        submittedNightAction.round === nightState.round
    ) {

        message("Твой выбор принят. Ожидай окончания ночи.");
        return;

    }

    const instructions = {

        mafia: "🎩 Выбери жертву",

        detective: "🕵️ Выбери игрока для проверки",

        doctor: "🩺 Выбери игрока для спасения"

    };

    title.textContent = instructions[myNightRole];

    Object.entries(nightPlayers).forEach(([uid, player]) => {

        if (!player.alive) return;

        if (
            uid === playerUID &&
            myNightRole !== "doctor"
        ) return;

        const button = document.createElement("button");

        button.className = "gold-button";
        button.textContent = player.name;

        button.style.width = "100%";
        button.style.marginBottom = "10px";

        button.addEventListener("click", async () => {

            const selectedRound = nightState.round;

const confirmed = await showMafiaModal({

    title: "Подтверди свой выбор",

    message:
        "Ты выбираешь игрока: " + player.name +
        ". Изменить решение после подтверждения нельзя.",

    type: "question",

    confirmMode: true,

    okText: "Подтвердить",

    cancelText: "Отмена"

});

if (!confirmed) return;

if (
    nightState?.phase !== "night" ||
    nightState.round !== selectedRound ||
    nightPlayers[playerUID]?.alive !== true ||
    nightPlayers[uid]?.alive !== true ||
    submittedNightAction?.round === selectedRound
) return;

            button.disabled = true;

            try {

                await set(
                    ref(
                        db,
                        "rooms/" + playerRoom +
                        "/nightActions/" + playerUID
                    ),
                    {
                        target: uid,
round: selectedRound
                    }
                );

            } catch (error) {

                console.error(error);

                alert(
                    "Не удалось выполнить действие: " +
                    error.message
                );

                button.disabled = false;

            }

        });

        area.appendChild(button);

    });

}
// ========================================
// ОБРАБОТКА РЕЗУЛЬТАТОВ НОЧИ
// ========================================

async function resolveNight() {
    

    if (
        !currentRoom ||
        auth.currentUser?.uid !== HOST_UID
    ) return;

    const roomRef = ref(db, "rooms/" + currentRoom);

    try {

        // Загружаем актуальные данные комнаты
        await get(roomRef);

        const result = await runTransaction(

            roomRef,

            room => {

                if (
                    !room ||
                    room.state?.phase !== "night" ||
                    room.state?.status !== "playing"
                ) return;

                const players = room.players || {};
                const roles = room.roles || {};
                const actions = room.nightActions || {};
                const round = room.state.round;

                const mafiaVotes = {};
                const savedPlayers = new Set();

                room.nightResults = {};

                Object.entries(actions).forEach(
                    ([uid, action]) => {

                        if (action.round !== round) return;

                        if (!players[uid]?.alive) return;

                        if (!players[action.target]?.alive) return;

                        const role = roles[uid];
                        const target = action.target;

                        // Действие мафии

                        if (
                            role === "mafia" &&
                            target !== uid &&
                            roles[target] !== "mafia"
                        ) {

                            mafiaVotes[target] =
                                (mafiaVotes[target] || 0) + 1;

                        }

                        // Действие доктора

                        if (role === "doctor") {

                            savedPlayers.add(target);

                        }

                        // Действие комиссара

                        if (
                            role === "detective" &&
                            target !== uid
                        ) {

                            room.nightResults[uid] = {

                                round: round,

                                target: target,

                                isMafia:
                                    roles[target] === "mafia"

                            };

                        }

                    }
                );

                const sortedVotes =
                    Object.entries(mafiaVotes).sort(
                        (a, b) => b[1] - a[1]
                    );

                let victim = null;

                if (
                    sortedVotes.length > 0 &&
                    (
                        sortedVotes.length === 1 ||
                        sortedVotes[0][1] > sortedVotes[1][1]
                    )
                ) {

                    victim = sortedVotes[0][0];

                }

                let announcement =
                    "Этой ночью никто не выбыл.";

                if (victim && !savedPlayers.has(victim)) {

                    players[victim].alive = false;

                    announcement =
                        "Этой ночью город покинул игрок: " +
                        players[victim].name;

                }

                room.players = players;

                room.nightActions = null;

                room.state = {

                    ...room.state,

                    phase: "day",

                    timerEnd: 0,

                    nightAnnouncement: announcement

};

return applyWinner(room);

            }

        );

        if (!result.committed) {

            alert("Сейчас нельзя завершить ночь.");
            return;

        }

        const state = result.snapshot.val().state;

        addLog(state.nightAnnouncement);

    } catch (error) {

        console.error(error);

        alert(
            "Ошибка завершения ночи: " +
            error.message
        );

    }

}
// ========================================
// ПАНЕЛЬ НОЧНЫХ ДЕЙСТВИЙ ВЕДУЩЕГО
// ========================================

let hostNightUnsubscribe = null;

function watchHostNightActions(code) {

    if (hostNightUnsubscribe) {
        hostNightUnsubscribe();
    }

    hostNightUnsubscribe = onValue(

        ref(db, "rooms/" + code),

        snapshot => {

            const room = snapshot.val();

            if (!room) return;

            const panel =
                document.getElementById("nightPanel");

            const list =
                document.getElementById("hostNightActions");

            const progress =
                document.getElementById("nightProgress");

            if (!panel || !list || !progress) return;

            const isNight =
                room.state?.phase === "night";

            panel.hidden = !isNight;

            if (!isNight) return;

            const players = room.players || {};
            const roles = room.roles || {};
            const actions = room.nightActions || {};

            const round = room.state.round;

            let total = 0;
            let completed = 0;

            list.replaceChildren();

            Object.entries(players).forEach(
                ([uid, player]) => {

                    if (!player.alive) return;

                    const role = roles[uid];

                    if (
                        !["mafia", "detective", "doctor"]
                            .includes(role)
                    ) return;

                    total++;

                    const action = actions[uid];

                    const done =
                        action?.round === round;

                    if (done) completed++;

                    const item =
                        document.createElement("div");

                    item.className = "player-item";

                    item.style.marginBottom = "10px";

                    const heading =
                        document.createElement("strong");

                    heading.textContent =
                        ROLE_INFO[role].icon + " " +
                        player.name + " — " +
                        ROLE_INFO[role].name;

                    const description =
                        document.createElement("p");

                    description.style.marginTop = "8px";

                    if (done) {

                        const targetName =
                            players[action.target]?.name ||
                            "Неизвестный игрок";

                        description.textContent =
                            "✓ Выбор: " + targetName;

                        description.style.color = "#81c784";

                    } else {

                        description.textContent =
                            "⏳ Ожидаем выбора";

                        description.style.color = "#dcb477";

                    }

                    item.appendChild(heading);
                    item.appendChild(description);

                    list.appendChild(item);

                }
            );

            progress.textContent =
                "Раунд " + round +
                " · Выполнено " +
                completed + " из " +
                total + " действий";

        },

        error => console.error(
            "Ошибка панели ночных действий:",
            error
        )

    );

}
// ========================================
// ДНЕВНОЕ ГОЛОСОВАНИЕ
// ========================================

let myVote = null;
let voteLoaded = false;

function watchMyVote(code) {

    onValue(

        ref(
            db,
            "rooms/" + code + "/votes/" + playerUID
        ),

        snapshot => {

            myVote = snapshot.val();

            voteLoaded = true;

            renderNightActions();

        },

        error => console.error(
            "Ошибка чтения голоса:",
            error
        )

    );

}

function renderVoting() {

    const area =
        document.getElementById("actionArea");

    const title =
        document.getElementById("actionTitle");

    if (!area || !title) return;

    title.textContent = "🗳️ Кого ты подозреваешь?";

    function message(text) {

        const p = document.createElement("p");

        p.className = "empty-state";

        p.textContent = text;

        area.appendChild(p);

    }

    if (nightPlayers[playerUID]?.alive !== true) {

        message("Ты выбыл и не можешь голосовать.");

        return;

    }

    if (!voteLoaded) {

        message("Загрузка голосования...");

        return;

    }

    if (myVote) {

        const name =
            nightPlayers[myVote]?.name ||
            "Игрок";

        message(
            "✓ Твой голос принят: " + name
        );

        message(
            "Ожидай результатов голосования."
        );

        return;

    }

    message(
        "Выбери одного подозреваемого. " +
        "Изменить голос будет нельзя."
    );

    const round = nightState.round;

    Object.entries(nightPlayers).forEach(
        ([uid, player]) => {

            if (!player.alive) return;

            if (uid === playerUID) return;

            const button =
                document.createElement("button");

            button.className = "gold-button";

            button.textContent = "👤 " + player.name;

            button.style.width = "100%";

            button.style.marginBottom = "10px";

            button.addEventListener(
                "click",
                async () => {

                    if (
                        nightState?.phase !== "vote" ||
                        nightState.round !== round ||
                        myVote
                    ) return;

                    const confirmed = await showMafiaModal({

    title: "Подтверждение голоса",

    message:
        "Ты голосуешь против игрока: " +
        player.name +
        ". После подтверждения изменить голос нельзя.",

    type: "question",

    confirmMode: true,

    okText: "Голосовать",

    cancelText: "Отмена"

});

if (!confirmed) return;

if (
    nightState?.phase !== "vote" ||
    nightState.round !== round ||
    nightPlayers[playerUID]?.alive !== true ||
    nightPlayers[uid]?.alive !== true ||
    myVote
) return;

                    area.querySelectorAll("button")
                        .forEach(btn => {
                            btn.disabled = true;
                        });

                    try {

                        await set(

                            ref(
                                db,
                                "rooms/" + playerRoom +
                                "/votes/" + playerUID
                            ),

                            uid

                        );

                    } catch (error) {

                        console.error(error);

                        alert(
                            "Не удалось проголосовать: " +
                            error.message
                        );

                        renderNightActions();

                    }

                }
            );

            area.appendChild(button);

        }
    );

}
// ========================================
// ПОДСЧЁТ ГОЛОСОВ
// ========================================

async function resolveVoting() {

    if (
        !currentRoom ||
        auth.currentUser?.uid !== HOST_UID
    ) return;

    const roomRef = ref(db, "rooms/" + currentRoom);

    try {

        await get(roomRef);

        const result = await runTransaction(

            roomRef,

            room => {

                if (
                    !room ||
                    room.state?.phase !== "vote" ||
                    room.state?.status !== "playing"
                ) return;

                const players = room.players || {};
                const votes = room.votes || {};
                const counts = {};

                // Подсчитываем голоса

                Object.entries(votes).forEach(
                    ([voter, target]) => {

                        if (!players[voter]?.alive) return;

                        if (!players[target]?.alive) return;

                        if (voter === target) return;

                        counts[target] =
                            (counts[target] || 0) + 1;

                    }
                );

                const sortedVotes =
                    Object.entries(counts).sort(
                        (a, b) => b[1] - a[1]
                    );

                let eliminated = null;

                if (
                    sortedVotes.length > 0 &&
                    (
                        sortedVotes.length === 1 ||
                        sortedVotes[0][1] > sortedVotes[1][1]
                    )
                ) {

                    eliminated = sortedVotes[0][0];

                }

                let announcement =
                    "По итогам голосования никто не выбыл.";

                if (eliminated) {

                    players[eliminated].alive = false;

                    announcement =
                        "По итогам голосования город покинул: " +
                        players[eliminated].name;

                }

                room.players = players;

                // Очищаем голоса для нового раунда

                room.votes = null;

                room.nightActions = null;

                room.nightResults = null;

                room.state = {

                    ...room.state,

                    phase: "night",

                    round: room.state.round + 1,

                    timerEnd: 0,

                    nightAnnouncement: null,

                    voteAnnouncement: announcement

};

return applyWinner(room);

            }

        );

        if (!result.committed) return;

        const state = result.snapshot.val().state;

        addLog(state.voteAnnouncement);

        if (state.phase !== "finished") {

    addLog(
        "Начался раунд № " + state.round
    );

}

    } catch (error) {

        console.error(error);

        alert(
            "Ошибка подсчёта голосов: " +
            error.message
        );

    }

}
// ========================================
// ПАНЕЛЬ ГОЛОСОВАНИЯ ВЕДУЩЕГО
// ========================================

let hostVoteUnsubscribe = null;

function watchHostVotes(code) {

    if (hostVoteUnsubscribe) {

        hostVoteUnsubscribe();

    }

    hostVoteUnsubscribe = onValue(

        ref(db, "rooms/" + code),

        snapshot => {

            const room = snapshot.val();

            if (!room) return;

            const panel =
                document.getElementById("votePanel");

            const progress =
                document.getElementById("voteProgress");

            const list =
                document.getElementById("hostVotes");

            const results =
                document.getElementById("voteResults");

            if (!panel || !progress || !list || !results) {
                return;
            }

            const isVoting =
                room.state?.phase === "vote";

            panel.hidden = !isVoting;

            if (!isVoting) return;

            const players = room.players || {};
            const votes = room.votes || {};

            const alivePlayers =
                Object.entries(players).filter(
                    ([uid, player]) => player.alive === true
                );

            let completed = 0;

            const counts = {};

            list.replaceChildren();
            results.replaceChildren();

            alivePlayers.forEach(([uid, player]) => {

                const target = votes[uid];

                const hasVoted =
                    typeof target === "string" &&
                    target !== uid &&
                    players[target]?.alive === true;

                if (hasVoted) {

                    completed++;

                    counts[target] =
                        (counts[target] || 0) + 1;

                }

                const item =
                    document.createElement("div");

                item.className = "player-item";

                item.style.marginBottom = "10px";

                const heading =
                    document.createElement("strong");

                heading.textContent =
                    "👤 " + player.name;

                const description =
                    document.createElement("p");

                description.style.marginTop = "8px";

                if (hasVoted) {

                    description.textContent =
                        "✓ Голос за: " +
                        players[target].name;

                    description.style.color = "#81c784";

                } else {

                    description.textContent =
                        "⏳ Ожидаем голос";

                    description.style.color = "#dcb477";

                }

                item.appendChild(heading);
                item.appendChild(description);

                list.appendChild(item);

            });

            progress.textContent =
                "Раунд " + room.state.round +
                " · Проголосовали " +
                completed + " из " +
                alivePlayers.length;

            // Отображаем результаты

            alivePlayers

                .sort(
                    (a, b) =>
                        (counts[b[0]] || 0) -
                        (counts[a[0]] || 0)
                )

                .forEach(([uid, player]) => {

                    const count = counts[uid] || 0;

                    const item =
                        document.createElement("div");

                    item.className = "player-item";

                    item.style.marginBottom = "10px";

                    const heading =
                        document.createElement("p");

                    heading.textContent =
                        player.name + " — Голосов: " + count;

                    const track =
                        document.createElement("div");

                    track.style.height = "8px";
                    track.style.background = "#46323e";
                    track.style.borderRadius = "10px";
                    track.style.marginTop = "10px";
                    track.style.overflow = "hidden";

                    const bar =
                        document.createElement("div");

                    bar.style.height = "100%";
                    bar.style.background = "#dcb477";

                    bar.style.width =
                        (alivePlayers.length
                            ? count / alivePlayers.length * 100
                            : 0) + "%";

                    track.appendChild(bar);

                    item.appendChild(heading);
                    item.appendChild(track);

                    results.appendChild(item);

                });

        },

        error => console.error(
            "Ошибка панели голосования:",
            error
        )

    );

}

// ========================================
// АВТОМАТИЧЕСКОЕ ОПРЕДЕЛЕНИЕ ПОБЕДИТЕЛЯ
// ========================================

function checkWinner(room) {

    const players = room.players || {};
    const roles = room.roles || {};

    let mafiaAlive = 0;
    let citizensAlive = 0;

    Object.entries(players).forEach(
        ([uid, player]) => {

            if (!player.alive) return;

            if (roles[uid] === "mafia") {

                mafiaAlive++;

            } else {

                citizensAlive++;

            }

        }
    );

    if (mafiaAlive === 0) {

        return "citizens";

    }

    if (mafiaAlive >= citizensAlive) {

        return "mafia";

    }

    return null;

}

function applyWinner(room) {

    const winner = checkWinner(room);

    if (!winner) return room;

    room.state = {

        ...room.state,

        phase: "finished",

        status: "finished",

        winner: winner,

        timerEnd: 0

    };

    return room;

}
// ========================================
// РАСКРЫТИЕ СЕКРЕТНЫХ РОЛЕЙ
// ========================================

async function showFinalRoles(code) {

    const container =
        document.getElementById("finalRoles");

    if (!container) return;

    try {

        const [playersSnapshot, rolesSnapshot] =
            await Promise.all([

                get(
                    ref(db, "rooms/" + code + "/players")
                ),

                get(
                    ref(db, "rooms/" + code + "/roles")
                )

            ]);

        const players =
            playersSnapshot.val() || {};

        const roles =
            rolesSnapshot.val() || {};

        container.replaceChildren();

        Object.entries(players).forEach(
            ([uid, player]) => {

                const role = ROLE_INFO[roles[uid]];

                if (!role) return;

                const item =
                    document.createElement("div");

                item.className = "player-item";

                item.style.marginBottom = "12px";

                item.style.padding = "15px";

                const name =
                    document.createElement("strong");

                name.textContent =
                    role.icon + " " + player.name +
                    (uid === playerUID ? " (Ты)" : "");

                const roleText =
                    document.createElement("p");

                roleText.textContent = role.name;

                roleText.style.marginTop = "8px";

                const status =
                    document.createElement("p");

                status.textContent = player.alive
                    ? "✓ Остался в игре"
                    : "✕ Выбыл";

                status.style.color = player.alive
                    ? "#81c784"
                    : "#bc8181";

                item.appendChild(name);

                item.appendChild(roleText);

                item.appendChild(status);

                container.appendChild(item);

            }
        );

    } catch (error) {

        console.error(
            "Ошибка раскрытия ролей:",
            error
        );

        container.textContent =
            "Не удалось загрузить роли участников.";

    }

}
// ========================================
// КОПИРОВАНИЕ КОДА И ПРИГЛАШЕНИЯ
// ========================================

async function copyGameText(text) {

    try {

        await navigator.clipboard.writeText(text);

        await showMafiaModal({

    title: "Успешно скопировано!",

    message:
        "Теперь можно отправить код или приглашение участникам.",

    type: "success",

    okText: "Отлично!"

});

    } catch (error) {

        prompt("Скопируйте текст вручную:", text);

    }

}

document.getElementById("copyRoomCode")
    ?.addEventListener("click", async () => {

        if (!currentRoom) return;

        await copyGameText(currentRoom);

    });

document.getElementById("copyInviteLink")
    ?.addEventListener("click", async () => {

        if (!currentRoom) return;

        const url = new URL(
            "player.html",
            window.location.href
        );

        url.searchParams.set("room", currentRoom);

        await copyGameText(url.href);

    });


// ========================================
// АВТОМАТИЧЕСКИЙ ВВОД КОДА КОМНАТЫ
// ========================================

if (document.getElementById("joinForm")) {

    const params = new URLSearchParams(
        window.location.search
    );

    const invitedRoom = params.get("room");

    if (invitedRoom && /^[0-9]{4}$/.test(invitedRoom)) {

        document.getElementById("roomInput").value =
            invitedRoom;

    }

}
// ========================================
// СОЗДАНИЕ НОВОЙ ИГРЫ
// ========================================

document.getElementById("newGame")
    ?.addEventListener("click", async () => {

        if (!currentRoom) return;

        if (auth.currentUser?.uid !== HOST_UID) return;

        const confirmed = await showMafiaModal({

    title: "Новая игра",

    message:
        "Будет создана новая игровая комната " +
        "с новым кодом приглашения. " +
        "История предыдущей партии сохранится.",

    type: "question",

    confirmMode: true,

    okText: "Создать игру",

    cancelText: "Отмена"

});

        if (!confirmed) return;

        const button = document.getElementById("newGame");

        button.disabled = true;

        try {

            const snapshot = await get(
                ref(db, "rooms/" + currentRoom + "/state")
            );

            if (snapshot.val()?.phase !== "finished") {

                alert("Сначала завершите текущую игру.");

                return;

            }

            createRoomButton.disabled = false;

            createRoomButton.click();

        } catch (error) {

            console.error(error);

            alert("Не удалось создать новую игру.");

        } finally {

            button.disabled = false;

        }

    });
    // ========================================
// ВОССТАНОВЛЕНИЕ ПОДКЛЮЧЕНИЯ ИГРОКА
// ========================================

async function restorePlayerSession() {

    if (!document.getElementById("joinForm")) return;

    const code = sessionStorage.getItem("mafiaRoom");

    if (!code || !/^[0-9]{4}$/.test(code)) return;

    const invitedRoom = new URLSearchParams(
        window.location.search
    ).get("room");

    if (invitedRoom && invitedRoom !== code) return;

    const button = document
        .getElementById("joinForm")
        .querySelector("button");

    button.disabled = true;
    button.textContent = "Восстанавливаем подключение...";

    try {

        await auth.authStateReady();

        const user = auth.currentUser;

        if (!user || !user.isAnonymous) {

            sessionStorage.removeItem("mafiaRoom");

            return;

        }

        const playerSnapshot = await get(

            ref(
                db,
                "rooms/" + code + "/players/" + user.uid
            )

        );

        if (!playerSnapshot.exists()) {

            sessionStorage.removeItem("mafiaRoom");

            return;

        }

        const player = playerSnapshot.val();

        playerUID = user.uid;
        playerRoom = code;
        playerNickname = player.name;

        document.getElementById("joinScreen").hidden = true;

        document.getElementById("waitingScreen").hidden = false;

        document.getElementById("welcomePlayer").textContent =
            player.name + ", с возвращением!";

        document.getElementById("currentRoom").textContent =
            code;

        watchRoomPlayers(code);
        watchRoomState(code);
        watchOwnRole(code);
        watchNightActions(code);
        watchMyVote(code);

    } catch (error) {

        console.error(
            "Ошибка восстановления подключения:",
            error
        );

        document.getElementById("joinError").textContent =
            "Не удалось восстановить подключение. " +
            "Проверь интернет и обнови страницу.";

    } finally {

        button.disabled = false;

        button.textContent =
            "Присоединиться к игре →";

    }

}

restorePlayerSession();
document.getElementById("leaveFinishedGame")
    ?.addEventListener("click", () => {

        sessionStorage.removeItem("mafiaRoom");

    });

    // ========================================
// ЗВУКОВОЙ ДВИЖОК MAFIA
// ========================================

let soundEnabled = false;
let audioContext = null;

const soundToggle = document.getElementById("soundToggle");

if (soundToggle) {

    soundToggle.addEventListener("click", async () => {

        try {

            if (!soundEnabled) {

                const AudioEngine =
                    window.AudioContext ||
                    window.webkitAudioContext;

                if (!audioContext) {
                    audioContext = new AudioEngine();
                }

                await audioContext.resume();

                soundEnabled = true;

                soundToggle.textContent =
                    "🔊 Звук включён";

                soundToggle.classList.add("active");

                playGameSound("enable");

            } else {

                soundEnabled = false;

                soundToggle.textContent =
                    "🔇 Звук выключен";

                soundToggle.classList.remove("active");

                await audioContext.suspend();

            }

        } catch (error) {

            console.error("Ошибка звука:", error);

        }

    });

}


// ========================================
// ГЕНЕРАЦИЯ ЗВУКОВ
// ========================================

function playTone(
    frequency,
    duration,
    delay = 0,
    type = "sine",
    volume = 0.06
) {

    if (!soundEnabled || !audioContext) return;

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    const start = audioContext.currentTime + delay;

    oscillator.type = type;
    oscillator.frequency.value = frequency;

    gain.gain.setValueAtTime(0.001, start);

    gain.gain.exponentialRampToValueAtTime(
        volume,
        start + 0.03
    );

    gain.gain.exponentialRampToValueAtTime(
        0.001,
        start + duration
    );

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    oscillator.start(start);
    oscillator.stop(start + duration);

}


// ========================================
// МЕЛОДИИ ИГРОВЫХ СОБЫТИЙ
// ========================================

function playGameSound(event) {

    if (!soundEnabled) return;

    switch (event) {

        case "enable":

            playTone(440, 0.15);
            playTone(660, 0.2, 0.15);

            break;

        case "night":

            playTone(220, 0.6);
            playTone(196, 0.6, 0.5);
            playTone(130.81, 1, 1);

            break;

        case "day":

            playTone(392, 0.4);
            playTone(523.25, 0.4, 0.3);
            playTone(659.25, 0.7, 0.6);

            break;

        case "vote":

            playTone(440, 0.2);
            playTone(440, 0.2, 0.3);
            playTone(587.33, 0.4, 0.6);

            break;

        case "tick":

            playTone(800, 0.1);

            break;

        case "timeout":

            playTone(330, 0.5);

            break;

        case "mafia":

            playTone(220, 0.5);
            playTone(261.63, 0.5, 0.4);
            playTone(311.13, 0.5, 0.8);
            playTone(130.81, 1.2, 1.2);

            break;

        case "citizens":

            playTone(523.25, 0.3);
            playTone(659.25, 0.3, 0.25);
            playTone(783.99, 0.3, 0.5);
            playTone(1046.5, 0.9, 0.75);

            break;

        case "finished":

            playTone(440, 0.3);
            playTone(330, 0.6, 0.3);

            break;

    }

}

// ========================================
// ЗВУКИ ПРИ СМЕНЕ ИГРОВОЙ ФАЗЫ
// ========================================

let lastSoundPhase = null;

function handlePhaseSound(state, roomCode) {

    const phaseKey =
        roomCode + ":" +
        state.round + ":" +
        state.phase;

    if (lastSoundPhase === phaseKey) return;

    lastSoundPhase = phaseKey;
    document.body.dataset.phase = state.phase;

document.querySelectorAll(".phase-panel")
    .forEach(panel => {

        panel.classList.remove("phase-animation");

        void panel.offsetWidth;

        panel.classList.add("phase-animation");

    });

    if (state.phase === "finished") {

        playGameSound(state.winner || "finished");
        if (
    state.winner === "mafia" ||
    state.winner === "citizens"
) {

    launchConfetti(state.winner);

}

    } else {

        playGameSound(state.phase);

    }

}
// ========================================
// ВИЗУАЛЬНЫЕ ЭФФЕКТЫ ИГРЫ
// ========================================

let lastVisualPhase = null;

function updateGameVisuals(state, roomCode) {

    const phaseKey =
        roomCode + ":" +
        state.round + ":" +
        state.phase;

    document.body.dataset.phase = state.phase;

    document.body.dataset.winner =
        state.phase === "finished"
            ? state.winner || ""
            : "";

    if (lastVisualPhase === phaseKey) return;

    lastVisualPhase = phaseKey;

    document.querySelectorAll(".phase-panel")
        .forEach(panel => {

            panel.classList.remove("phase-animation");

            void panel.offsetWidth;

            panel.classList.add("phase-animation");

        });

}

// ========================================
// ПРАЗДНИЧНОЕ КОНФЕТТИ
// ========================================

function launchConfetti(winner) {

    if (
        window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches
    ) return;

    document.querySelector(".confetti-container")?.remove();

    const container = document.createElement("div");

    container.className = "confetti-container";

    container.setAttribute("aria-hidden", "true");

    document.body.appendChild(container);

    const colors = winner === "mafia"
        ? ["#8b1538", "#c94a68", "#dcb477", "#783e8e"]
        : ["#e5b775", "#ffffff", "#65b987", "#f6d365"];

    for (let i = 0; i < 80; i++) {

        const piece = document.createElement("div");

        piece.className = "confetti-piece";

        piece.style.left =
            Math.random() * 100 + "%";

        piece.style.background =
            colors[Math.floor(Math.random() * colors.length)];

        piece.style.animationDuration =
            2 + Math.random() * 3 + "s";

        piece.style.animationDelay =
            Math.random() * 1.5 + "s";

        container.appendChild(piece);

    }

    setTimeout(() => {

        container.remove();

    }, 7000);

}
// ========================================
// ВОССТАНОВЛЕНИЕ КАБИНЕТА ВЕДУЩЕГО
// ========================================

async function restoreHostSession() {

    if (!document.getElementById("hostDashboard")) return;

    if (currentRoom) return;

    const code = localStorage.getItem("mafiaHostRoom");

    if (!code || !/^[0-9]{4}$/.test(code)) return;

    createRoomButton.disabled = true;

    createRoomButton.textContent =
        "Восстанавливаем комнату...";

    try {

        await auth.authStateReady();

        if (auth.currentUser?.uid !== HOST_UID) {

            createRoomButton.disabled = false;
            createRoomButton.textContent = "Создать комнату";

            return;

        }

        const snapshot = await get(
            ref(db, "rooms/" + code)
        );

        const room = snapshot.val();

        if (
            !room ||
            room.hostId !== auth.currentUser.uid ||
            !room.state
        ) {

            localStorage.removeItem("mafiaHostRoom");

            createRoomButton.disabled = false;
            createRoomButton.textContent = "Создать комнату";

            return;

        }

        currentRoom = code;

        hostRoles = room.roles || {};

        gameStarted = room.state.phase !== "waiting";

        document.getElementById("roomCode").textContent =
            code;

        document.getElementById("copyRoomCode").disabled =
            false;

        document.getElementById("copyInviteLink").disabled =
            false;

        document.getElementById("newGame").hidden =
            room.state.phase !== "finished";

        createRoomButton.textContent =
            "Комната создана";

        createRoomButton.disabled = true;

        document.getElementById("startGame").textContent =
            gameStarted
                ? "Роли распределены"
                : "Распределить роли и начать игру";

        if (room.state.phase === "waiting") {

            document.getElementById("phaseIcon").textContent =
                "🕰️";

            document.getElementById("phaseTitle").textContent =
                "Ожидание игроков";

            document.getElementById("phaseDescription").textContent =
                "Сообщите участникам код комнаты: " + code;

        }

        watchPlayers(code);
        watchHostState(code);
        watchHostNightActions(code);
        watchHostVotes(code);
        watchGameLogs(code);

        addLog(
            "Подключение ведущего восстановлено."
        );

    } catch (error) {

        console.error(
            "Ошибка восстановления кабинета:",
            error
        );

        createRoomButton.disabled = true;

        createRoomButton.textContent =
            "Ошибка подключения";

        alert(
            "Не удалось восстановить комнату. " +
            "Проверьте интернет и обновите страницу."
        );

    }

}


// Восстановление после авторизации

if (document.getElementById("hostDashboard")) {

    onAuthStateChanged(auth, user => {

        if (user && user.uid === HOST_UID) {

            restoreHostSession();

        }

    });

}
// ========================================
// СОБСТВЕННЫЕ ВСПЛЫВАЮЩИЕ ОКНА
// ========================================

function showMafiaModal({

    title = "Уведомление",
    message = "",
    type = "info",
    confirmMode = false,
    inputMode = false,
    defaultValue = "",
    okText = "Понятно",
    cancelText = "Отмена"

} = {}) {

    return new Promise(resolve => {

        const previousFocus = document.activeElement;

        const overlay = document.createElement("div");

        overlay.className = "mafia-modal";

        const card = document.createElement("div");

        card.className = "mafia-modal-card";
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        card.setAttribute("aria-label", title);

        const icons = {
            success: "✓",
            error: "!",
            warning: "⚠",
            question: "?",
            info: "ℹ",
            timer: "⏳"
        };

        const icon = document.createElement("div");

        icon.className = "mafia-modal-icon " + type;
        icon.textContent = icons[type] || "ℹ";

        const heading = document.createElement("h2");

        heading.className = "mafia-modal-title";
        heading.textContent = title;

        const description = document.createElement("p");

        description.className = "mafia-modal-message";
        description.textContent = message;

        card.append(icon, heading, description);

        let input = null;

        if (inputMode) {

            input = document.createElement("input");

            input.className = "mafia-modal-input";
            input.type = "text";
            input.value = defaultValue;
            input.setAttribute("aria-label", title);

            card.appendChild(input);

        }

        const actions = document.createElement("div");

        actions.className = "mafia-modal-actions";

        function closeModal(value) {

            document.removeEventListener(
                "keydown",
                handleKeyboard
            );

            overlay.remove();

            previousFocus?.focus();

            resolve(value);

        }

        if (confirmMode || inputMode) {

            const cancel = document.createElement("button");

            cancel.type = "button";
            cancel.className = "mafia-modal-cancel";
            cancel.textContent = cancelText;

            cancel.addEventListener("click", () => {

                closeModal(inputMode ? null : false);

            });

            actions.appendChild(cancel);

        }

        const ok = document.createElement("button");

        ok.type = "button";
        ok.className = "mafia-modal-ok";
        ok.textContent = okText;

        ok.addEventListener("click", () => {

            closeModal(inputMode ? input.value : true);

        });

        actions.appendChild(ok);

        card.appendChild(actions);
        overlay.appendChild(card);
        document.body.appendChild(overlay);

        function handleKeyboard(event) {

            if (event.key === "Escape") {

                event.preventDefault();

                closeModal(inputMode ? null : false);

            }

            if (event.key === "Enter" && event.target === input) {

                event.preventDefault();

                ok.click();

            }

            if (event.key === "Tab") {

                const elements = Array.from(
                    card.querySelectorAll("button, input")
                );

                const first = elements[0];
                const last = elements[elements.length - 1];

                if (
                    event.shiftKey &&
                    document.activeElement === first
                ) {

                    event.preventDefault();
                    last.focus();

                } else if (
                    !event.shiftKey &&
                    document.activeElement === last
                ) {

                    event.preventDefault();
                    first.focus();

                }

            }

        }

        document.addEventListener(
            "keydown",
            handleKeyboard
        );

        if (input) {

            input.focus();
            input.select();

        } else {

            ok.focus();

        }

    });

}
// ========================================
// ВЫХОД ИЗ АККАУНТА ВЕДУЩЕГО
// ========================================

document.getElementById("logoutHost")
    ?.addEventListener("click", async () => {

        const confirmed = await showMafiaModal({
            title: "Выход из аккаунта",
            message: "Ты действительно хочешь выйти? Игровая комната и её данные будут сохранены.",
            type: "question",
            confirmMode: true,
            okText: "Выйти",
            cancelText: "Отмена"
        });

        if (!confirmed) return;

        try {

            await signOut(hostAuth);

            window.location.reload();

        } catch (error) {

            console.error(error);

            await showMafiaModal({
                title: "Ошибка",
                message: "Не удалось выйти из аккаунта.",
                type: "error",
                okText: "Понятно"
            });

        }

    });