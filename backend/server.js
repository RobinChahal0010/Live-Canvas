// ============================================================
// LIVE CANVAS - SERVER
// Express + Socket.IO
// Real-Time Collaborative Board Server
// ============================================================

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { JWT_SECRET } = require("./config");
const authRoutes = require("./routes/auth");
const boardRoutes = require("./routes/boards");
const Board = require("./models/Board");


// ============================================================
// APP SETUP
// ============================================================

const app = express();

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// ============================================================
// MIDDLEWARE
// ============================================================

app.use((req, res, next) => {
    const allowedOrigin = process.env.FRONTEND_ORIGIN || req.headers.origin;
    if (allowedOrigin) {
        res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
        res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }
    next();
});

app.use(express.json({
    limit: "10mb"
}));

const uploadRoutes = require("./Upload");
app.use(uploadRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/boards", boardRoutes);


// ============================================================
// HEALTH CHECK
// ============================================================

app.get("/health", (req, res) => {

    res.json({
        status: "ok",
        service: "LiveCanvas",
        boards: boards.size,
        time: new Date().toISOString()
    });

});


// ============================================================
// SERVE REACT FRONTEND (PRODUCTION BUILD)
// ============================================================

const frontendDistDir = path.join(__dirname, "..", "frontend", "dist");

if (fs.existsSync(frontendDistDir)) {
    app.use(express.static(frontendDistDir));

    app.use((req, res, next) => {
        if (
            req.method !== "GET" ||
            req.path.startsWith("/api/") ||
            req.path.startsWith("/uploads/") ||
            req.path.startsWith("/socket.io/") ||
            req.path === "/health"
        ) {
            return next();
        }
        return res.sendFile(path.join(frontendDistDir, "index.html"));
    });
}


// ============================================================
// BOARD STORAGE
// ============================================================
//
// Every board has its own state.
//
// Example:
//
// boards
//   └── DUKYTOHY
//         ├── users
//         ├── canvasStyle
//         ├── pages
//         ├── currentPage
//         ├── zoom
//         ├── title
//         ├── drawingOperations
//         └── objects
//
// In-memory cache for fast collaboration, backed by MongoDB persistence.
//

const boards = new Map();

// Debounced MongoDB persistence prevents one database write per drawing segment.
const boardPersistTimers = new Map();

function scheduleBoardPersist(board) {
    if (!board || !board.boardId) return;

    const boardId = board.boardId;
    const previousTimer = boardPersistTimers.get(boardId);
    if (previousTimer) clearTimeout(previousTimer);

    const timer = setTimeout(async () => {
        boardPersistTimers.delete(boardId);

        // Snapshot the current in-memory state at the time the save runs.
        const snapshot = {
            boardId: board.boardId,
            title: board.title || "",
            canvasStyle: board.canvasStyle || "blank",
            currentPage: Number.isInteger(board.currentPage) ? board.currentPage : 0,
            pages: Array.isArray(board.pages) ? board.pages : [],
            updatedAt: board.updatedAt || Date.now()
        };

        try {
            await Board.updateOne(
                { boardId },
                { $set: snapshot },
                { upsert: true, runValidators: true }
            );
        } catch (error) {
            console.error(`Failed to persist board ${boardId}:`, error.message);
        }
    }, 750);

    boardPersistTimers.set(boardId, timer);
}

async function loadOrCreateBoard(boardId, initialCanvasStyle = "blank", userId = null) {
    const savedBoard = await Board.findOne({ boardId }).lean();
    if (savedBoard) {
        if (userId && (!Array.isArray(savedBoard.members) || !savedBoard.members.includes(String(userId)))) {
            await Board.updateOne(
                { boardId },
                { $addToSet: { members: String(userId) } }
            ).catch((err) => console.error(`Failed to add member to ${boardId}:`, err.message));
        }

        const cachedBoard = boards.get(boardId);
        if (cachedBoard) return cachedBoard;

        const board = {
            boardId: savedBoard.boardId,
            title: savedBoard.title || "",
            canvasStyle: savedBoard.canvasStyle || "blank",
            currentPage: Number.isInteger(savedBoard.currentPage) ? savedBoard.currentPage : 0,
            pages: Array.isArray(savedBoard.pages) && savedBoard.pages.length
                ? savedBoard.pages
                : createDefaultBoard(boardId).pages,
            updatedAt: savedBoard.updatedAt || Date.now()
        };

        // Guard against an invalid current page in stored data.
        if (board.currentPage >= board.pages.length) {
            board.currentPage = board.pages.length - 1;
        }
        boards.set(boardId, board);
        console.log(`Loaded board from MongoDB: ${boardId}`);
        return board;
    }

    // If the board was deleted from MongoDB directly, drop any stale in-memory copy.
    const pendingTimer = boardPersistTimers.get(boardId);
    if (pendingTimer) {
        clearTimeout(pendingTimer);
        boardPersistTimers.delete(boardId);
    }
    boards.delete(boardId);

    const board = getBoard(boardId, initialCanvasStyle);
    const now = Date.now();
    await Board.updateOne(
        { boardId },
        {
            $setOnInsert: {
                boardId: board.boardId,
                title: board.title || "",
                canvasStyle: board.canvasStyle || "blank",
                ownerId: userId ? String(userId) : null,
                members: userId ? [String(userId)] : [],
                colorIndex: 0,
                currentPage: board.currentPage || 0,
                pages: board.pages || [],
                createdAt: now,
                updatedAt: board.updatedAt || now
            }
        },
        { upsert: true }
    );
    return board;
}


// ============================================================
// CREATE DEFAULT BOARD STATE
// ============================================================

function createDefaultBoard(boardId, canvasStyle = "blank") {

    return {

        boardId,

        title: "",

        canvasStyle,

        currentPage: 0,

        pages: [
            {
                id: "page-1",
                height: 700,
                canvasData: null,

                // Drawing operations for this page
                drawings: [],

                // Text, shapes, images, sticky notes, tables
                objects: []
            }
        ],

        updatedAt: Date.now()

    };

}


// ============================================================
// GET OR CREATE BOARD
// ============================================================

function getBoard(boardId, initialCanvasStyle = "blank") {

    if (!boards.has(boardId)) {

        const validStyles = ["blank", "grid", "dots", "lines"];
        const canvasStyle = validStyles.includes(initialCanvasStyle)
            ? initialCanvasStyle
            : "blank";

        boards.set(
            boardId,
            createDefaultBoard(boardId, canvasStyle)
        );

        console.log(
            `Created new board: ${boardId}`
        );

    }

    return boards.get(boardId);

}


// ============================================================
// VALIDATE BOARD ID
// ============================================================

function cleanBoardId(boardId) {

    if (
        typeof boardId !== "string"
    ) {
        return null;
    }

    const cleaned =
        boardId.trim();

    if (!cleaned) {
        return null;
    }

    // Prevent absurdly large IDs
    if (cleaned.length > 100) {
        return null;
    }

    return cleaned;

}


// ============================================================
// VALIDATE USERNAME
// ============================================================

function cleanUsername(username) {

    if (
        typeof username !== "string"
    ) {
        return null;
    }

    const cleaned =
        username.trim();

    if (!cleaned) {
        return null;
    }

    if (cleaned.length > 100) {
        return cleaned.substring(0, 100);
    }

    return cleaned;

}


// ============================================================
// GET USERS IN BOARD
// ============================================================

function getBoardUsers(boardId) {

    const room =
        io.sockets.adapter.rooms.get(
            boardId
        );

    if (!room) {
        return [];
    }

    const users = [];
    const seen = new Set();

    for (const socketId of room) {

        const userSocket =
            io.sockets.sockets.get(
                socketId
            );

        if (
            userSocket &&
            userSocket.username &&
            !seen.has(userSocket.username)
        ) {
            seen.add(userSocket.username);

            users.push({
                username: userSocket.username,
                profileIdx: userSocket.profileIdx || "1"
            });

        }

    }

    return users;

}


// ============================================================
// GET USER COUNT
// ============================================================

function getUserCount(boardId) {

    return getBoardUsers(boardId).length;

}


// ============================================================
// SANITIZE DRAW OPERATION
// ============================================================

function sanitizeDrawing(data) {

    if (!data || typeof data !== "object") {
        return null;
    }

    const x1 = Number(data.x1);
    const y1 = Number(data.y1);
    const x2 = Number(data.x2);
    const y2 = Number(data.y2);

    if (
        !Number.isFinite(x1) ||
        !Number.isFinite(y1) ||
        !Number.isFinite(x2) ||
        !Number.isFinite(y2)
    ) {
        return null;
    }

    const allowedTools = [
        "pen",
        "eraser",
        "highlighter",
        "lightPen"
    ];

    const tool =
        allowedTools.includes(data.tool)
            ? data.tool
            : "pen";

    const lineWidth =
        Number(data.lineWidth);

    return {

        x1,
        y1,
        x2,
        y2,

        color:
            typeof data.color === "string"
                ? data.color
                : "#172033",

        lineWidth:
            Number.isFinite(lineWidth)
                ? Math.max(
                    1,
                    Math.min(
                        lineWidth,
                        100
                    )
                )
                : 4,

        tool

    };

}


// ============================================================
// SOCKET CONNECTION
// ============================================================

// ============================================================
// SOCKET.IO AUTH MIDDLEWARE
// ============================================================

io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) {
        console.error(
            `Socket authentication rejected ${socket.id}: no JWT token`
        );
        return next(new Error("Authentication required"));
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        socket.user = decoded;
        console.log(
            `Socket authenticated: ${socket.id} (${decoded.email || decoded.name || "unknown user"})`
        );
        next();
    } catch (err) {
        console.error(
            `Socket authentication rejected ${socket.id}: ${err.message}`
        );
        return next(new Error("Invalid or expired token"));
    }
});

io.on("connection", (socket) => {

    console.log(
        "User connected:",
        socket.id
    );


    // ========================================================
    // JOIN ROOM
    // ========================================================

    socket.on(
        "join-room",
        async (boardId, username, profileIdx, initialCanvasStyle) => {

            try {
            boardId =
                cleanBoardId(boardId);

            username =
                cleanUsername(username);


            // ------------------------------------------------
            // VALIDATION
            // ------------------------------------------------

            if (!boardId) {

                console.log(
                    "Join rejected: invalid board"
                );

                socket.emit(
                    "join-error",
                    {
                        message:
                            "Invalid board ID."
                    }
                );

                return;
            }


            if (!username) {

                console.log(
                    "Join rejected: username missing"
                );

                socket.emit(
                    "join-error",
                    {
                        message:
                            "Username is required."
                    }
                );

                return;
            }


            // ------------------------------------------------
            // LEAVE PREVIOUS BOARD IF NECESSARY
            // ------------------------------------------------

            if (
                socket.boardId &&
                socket.boardId !== boardId
            ) {

                socket.leave(
                    socket.boardId
                );

            }


            // ------------------------------------------------
            // STORE SOCKET INFORMATION
            // ------------------------------------------------

            socket.boardId =
                boardId;

            // Use the verified identity from JWT, not the client-claimed username
            username = socket.user.name;

            socket.username =
                username;

            socket.profileIdx =
                String(profileIdx || "1");


            // ------------------------------------------------
            // GET / CREATE BOARD
            // ------------------------------------------------

            const board =
                await loadOrCreateBoard(boardId, initialCanvasStyle, socket.user?.userId || null);


            // ------------------------------------------------
            // JOIN SOCKET.IO ROOM
            // ------------------------------------------------

            socket.join(boardId);


            console.log(
                `${username} joined board ${boardId}`
            );


            // ------------------------------------------------
            // GET CURRENT USERS
            // ------------------------------------------------

            const users =
                getBoardUsers(boardId);

            const userCount =
                users.length;


            // ------------------------------------------------
            // SEND BOARD INFORMATION
            // ------------------------------------------------

            socket.emit(
                "room-joined",
                {

                    boardId: boardId,
    username: username,
    userCount: userCount,
    users: users,

    // IMPORTANT
    canvasStyle: board.canvasStyle,

                    // Current board state
                    boardState: board

                }
            );


            // ------------------------------------------------
            // SEND BOARD STATE SEPARATELY
            // ------------------------------------------------
            //
            // This gives the frontend a clean event to listen
            // to when we update script.js.
            //

            socket.emit(
                "board-state",
                board
            );


            // ------------------------------------------------
            // INFORM OTHER USERS
            // ------------------------------------------------

            socket.to(
                boardId
            ).emit(
                "user-joined",
                {

                    username,

                    userCount,

                    users

                }
            );


            console.log(
                "Board:",
                boardId
            );

            console.log(
                "Users:",
                users
            );

            console.log(
                "User count:",
                userCount
            );

            } catch (error) {
                console.error(`Failed to join board ${boardId}:`, error);
                socket.emit("join-error", {
                    message: "Could not load this board. Please try again."
                });
            }
        }
    );


    // ========================================================
    // CANVAS DRAW
    // ========================================================
    //
    // Existing frontend already sends:
    //
    // socket.emit("canvas-draw", data)
    //
    // So this remains compatible.
    //

    // ============================================================
// CANVAS STYLE SYNC
// ============================================================

socket.on("canvas-style-change", (data) => {

    if (!socket.boardId || !data) {
        return;
    }

    const style =
        typeof data.style === "string"
            ? data.style.trim().toLowerCase()
            : "blank";

    const validStyles = [
        "blank",
        "grid",
        "dots",
        "lines"
    ];

    if (!validStyles.includes(style)) {
        return;
    }

    // Keep the style on the board that is sent to clients when they join.
    const boardState = getBoard(socket.boardId);

    boardState.canvasStyle = style;
    boardState.updatedAt = Date.now();
    scheduleBoardPersist(boardState);

    console.log(
        `Canvas style changed: ${socket.boardId} -> ${style}`
    );

    // Send to EVERY OTHER USER in this board
    socket.to(socket.boardId).emit(
        "canvas-style-change",
        {
            style: style
        }
    );
});

    socket.on(
        "canvas-draw",
        (data) => {

            if (
                !socket.boardId ||
                !data
            ) {
                return;
            }


            const drawing =
                sanitizeDrawing(data);

            if (!drawing) {
                return;
            }

            console.log(
                `Canvas draw received: ${socket.username || socket.id} in board ${socket.boardId}`
            );


            const board =
                getBoard(
                    socket.boardId
                );


            // ------------------------------------------------
            // CURRENT PAGE
            // ------------------------------------------------

            const pageIndex =
                Number.isInteger(
                    data.pageIndex
                )
                    ? data.pageIndex
                    : board.currentPage;


            // ------------------------------------------------
            // MAKE SURE PAGE EXISTS
            // ------------------------------------------------

            while (
                board.pages.length <= pageIndex
            ) {

                board.pages.push({

                    id:
                        `page-${board.pages.length + 1}`,

                    height: 700,

                    drawings: [],

                    objects: []

                });

            }


            // ------------------------------------------------
            // STORE DRAWING
            // ------------------------------------------------

            board.pages[
                pageIndex
            ].drawings.push(
                drawing
            );


            // ------------------------------------------------
            // UPDATE BOARD
            // ------------------------------------------------

            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            // ------------------------------------------------
            // BROADCAST TO OTHER USERS
            // ------------------------------------------------

            socket.to(
                socket.boardId
            ).emit(
                "canvas-draw",
                {

                    ...drawing,

                    pageIndex

                }
            );

            const room =
                io.sockets.adapter.rooms.get(
                    socket.boardId
                );

            console.log(
                `Canvas draw broadcast: board ${socket.boardId}, recipients ${Math.max(0, (room?.size || 0) - 1)}`
            );

            socket.to(
                socket.boardId
            ).emit(
                "board-state",
                board
            );

        }
    );


    // ========================================================
    // CANVAS STYLE
    // ========================================================
    //
    // Frontend will use this when the user changes:
    //
    // blank
    // grid
    // dots
    // lines
    //

    socket.on(
        "canvas-style",
        (data) => {

            if (!socket.boardId) {
                return;
            }


            let style = data;

            if (
                data &&
                typeof data === "object"
            ) {

                style =
                    data.style;

            }


            if (
                typeof style !== "string"
            ) {

                return;

            }


            const allowedStyles = [
                "blank",
                "grid",
                "dots",
                "lines"
            ];


            if (
                !allowedStyles.includes(style)
            ) {

                return;

            }


            const board =
                getBoard(
                    socket.boardId
                );


            board.canvasStyle =
                style;

            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "canvas-style",
                {

                    style

                }
            );


            console.log(
                `Canvas style changed: ${socket.boardId} -> ${style}`
            );

        }
    );


    // ========================================================
    // SAVE BOARD STATE (FROM FRONTEND SCHEDULE / AUTO-SAVE)
    // ========================================================

    socket.on(
        "save-board-state",
        (incomingState) => {

            if (!socket.boardId || !incomingState || typeof incomingState !== "object") {
                return;
            }

            const board = getBoard(socket.boardId);

            if (typeof incomingState.title === "string" && incomingState.title.trim()) {
                board.title = incomingState.title.trim();
            }

            if (typeof incomingState.canvasStyle === "string") {
                const allowedStyles = ["blank", "grid", "dots", "lines"];
                if (allowedStyles.includes(incomingState.canvasStyle)) {
                    board.canvasStyle = incomingState.canvasStyle;
                }
            }

            if (Number.isInteger(incomingState.currentPage)) {
                board.currentPage = Math.max(0, incomingState.currentPage);
            }

            if (Array.isArray(incomingState.pages)) {
                board.pages = sanitizePages(incomingState.pages);
            }

            if (Number.isFinite(Number(incomingState.zoom))) {
                board.zoom = Math.min(200, Math.max(50, Number(incomingState.zoom)));
            }

            board.updatedAt = Date.now();
            scheduleBoardPersist(board);

            socket.to(socket.boardId).emit("board-state", board);
        }
    );


    // ========================================================
    // DOCUMENT STATE
    // ========================================================
    //
    // Used for:
    //
    // title
    // zoom
    // current page
    // pages
    // canvas style
    //
    // This is the main synchronization event.
    //

    socket.on(
        "document-state",
        (incomingState) => {

            if (!socket.boardId) {
                return;
            }

            if (
                !incomingState ||
                typeof incomingState !== "object"
            ) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            // ------------------------------------------------
            // TITLE
            // ------------------------------------------------

            if (
                typeof incomingState.title ===
                "string"
            ) {

                board.title =
                    incomingState.title;

            }


            // ------------------------------------------------
            // CANVAS STYLE
            // ------------------------------------------------

            if (
                typeof incomingState.canvasStyle ===
                "string"
            ) {

                const allowedStyles = [
                    "blank",
                    "grid",
                    "dots",
                    "lines"
                ];

                if (
                    allowedStyles.includes(
                        incomingState.canvasStyle
                    )
                ) {

                    board.canvasStyle =
                        incomingState.canvasStyle;

                }

            }


            // ------------------------------------------------
            // CURRENT PAGE
            // ------------------------------------------------

            if (
                Number.isInteger(
                    incomingState.currentPage
                )
            ) {

                board.currentPage =
                    Math.max(
                        0,
                        incomingState.currentPage
                    );

            }


            // ------------------------------------------------
            // PAGES
            // ------------------------------------------------

            if (
                Array.isArray(
                    incomingState.pages
                )
            ) {

                board.pages =
                    sanitizePages(
                        incomingState.pages
                    );

            }

            if (Number.isFinite(Number(incomingState.zoom))) {
                board.zoom =
                    Math.min(
                        200,
                        Math.max(
                            50,
                            Number(incomingState.zoom)
                        )
                    );
            }


            // ------------------------------------------------
            // UPDATE TIME
            // ------------------------------------------------

            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            // ------------------------------------------------
            // BROADCAST
            // ------------------------------------------------

            socket.to(
                socket.boardId
            ).emit(
                "document-state",
                board
            );

        }
    );


    // ========================================================
    // FULL BOARD STATE
    // ========================================================
    //
    // Useful when the frontend wants to explicitly push
    // the complete board.
    //

    socket.on(
        "board-state-update",
        (incomingState, acknowledge) => {

            const respond = typeof acknowledge === "function"
                ? acknowledge
                : () => {};

            if (!socket.boardId) {
                respond({ success: false });
                return;
            }

            if (
                !incomingState ||
                typeof incomingState !== "object"
            ) {
                respond({ success: false });
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const sanitized =
                sanitizeBoardState(
                    incomingState,
                    board
                );


            boards.set(
                socket.boardId,
                sanitized
            );
            scheduleBoardPersist(sanitized);


            socket.to(
                socket.boardId
            ).emit(
                "board-state",
                sanitized
            );

            respond({ success: true, boardId: socket.boardId });

        }
    );


    // ========================================================
    // OBJECT ADD
    // ========================================================
    //
    // Text
    // Shape
    // Image
    // Sticky
    // Table
    //

    socket.on(
        "object-add",
        (data) => {

            if (!socket.boardId) {
                return;
            }

            if (
                !data ||
                typeof data !== "object"
            ) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const pageIndex =
                Number.isInteger(
                    data.pageIndex
                )
                    ? data.pageIndex
                    : board.currentPage;


            while (
                board.pages.length <= pageIndex
            ) {

                board.pages.push({

                    id:
                        `page-${board.pages.length + 1}`,

                    height: 700,

                    drawings: [],

                    objects: []

                });

            }


            const object =
                sanitizeObject(
                    data.object || data
                );


            if (!object) {
                return;
            }


            board.pages[
                pageIndex
            ].objects.push(
                object
            );


            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "object-add",
                {

                    object,

                    pageIndex

                }
            );

        }
    );


    // ========================================================
    // OBJECT UPDATE
    // ========================================================

    socket.on(
        "object-update",
        (data) => {

            if (!socket.boardId) {
                return;
            }

            if (
                !data ||
                typeof data !== "object"
            ) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const pageIndex =
                Number.isInteger(
                    data.pageIndex
                )
                    ? data.pageIndex
                    : board.currentPage;


            const objectId =
                data.objectId || data.id;


            if (
                !objectId ||
                !board.pages[pageIndex]
            ) {

                return;

            }


            const objectIndex =
                board.pages[
                    pageIndex
                ].objects.findIndex(
                    object =>
                        object.id === objectId
                );


            if (
                objectIndex === -1
            ) {

                return;

            }


            const updatedObject =
                sanitizeObject(
                    data.object || data
                );


            if (!updatedObject) {
                return;
            }


            board.pages[
                pageIndex
            ].objects[
                objectIndex
            ] =
                updatedObject;


            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "object-update",
                {

                    objectId,

                    object:
                        updatedObject,

                    pageIndex

                }
            );

        }
    );


    // ========================================================
    // OBJECT DELETE
    // ========================================================

    socket.on(
        "object-delete",
        (data) => {

            if (!socket.boardId) {
                return;
            }

            if (
                !data ||
                typeof data !== "object"
            ) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const pageIndex =
                Number.isInteger(
                    data.pageIndex
                )
                    ? data.pageIndex
                    : board.currentPage;


            if (
                !board.pages[pageIndex]
            ) {

                return;

            }


            const targetObjectId =
                data.objectId ||
                data.id;

            if (!targetObjectId) {
                return;
            }

            board.pages[
                pageIndex
            ].objects =
                board.pages[
                    pageIndex
                ].objects.filter(
                    object =>
                        object.id !==
                        targetObjectId
                );


            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "object-delete",
                {

                    objectId:
                        targetObjectId,

                    id:
                        targetObjectId,

                    pageIndex

                }
            );

        }
    );


    // ========================================================
    // PAGE CHANGE
    // ========================================================

    socket.on(
        "page-change",
        (data) => {

            if (!socket.boardId) {
                return;
            }


            const pageIndex =
                Number.isInteger(
                    data?.pageIndex
                )
                    ? data.pageIndex
                    : 0;


            const board =
                getBoard(
                    socket.boardId
                );


            if (
                pageIndex < 0 ||
                pageIndex >= board.pages.length
            ) {

                return;

            }


            board.currentPage =
                pageIndex;

            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "page-change",
                {

                    pageIndex

                }
            );

        }
    );


    // ========================================================
    // PAGE ADD
    // ========================================================

    socket.on(
        "page-add",
        (data) => {

            if (!socket.boardId) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const page =
                {

                    id:
                        `page-${Date.now()}-${Math.random()
                            .toString(36)
                            .slice(2, 8)}`,

                    height:
                        Number(data?.height) || 700,

                    drawings: [],

                    objects: []

                };


            board.pages.push(
                page
            );


            board.currentPage =
                board.pages.length - 1;


            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "page-add",
                {

                    page,

                    pageIndex:
                        board.pages.length - 1

                }
            );

        }
    );


    // ========================================================
    // PAGE RESIZE / EXTEND
    // ========================================================

    socket.on(
        "page-resize",
        (data) => {

            if (!socket.boardId) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const pageIndex =
                Number.isInteger(
                    data?.pageIndex
                )
                    ? data.pageIndex
                    : board.currentPage;


            const height =
                Number(data?.height);


            if (
                !Number.isFinite(height) ||
                height < 300 ||
                height > 100000
            ) {

                return;

            }


            if (
                !board.pages[pageIndex]
            ) {

                return;

            }


            board.pages[
                pageIndex
            ].height =
                height;


            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "page-resize",
                {

                    pageIndex,

                    height

                }
            );

        }
    );


    // ========================================================
    // CLEAR CANVAS
    // ========================================================

    socket.on(
        "canvas-clear",
        (data) => {

            if (!socket.boardId) {
                return;
            }


            const board =
                getBoard(
                    socket.boardId
                );


            const pageIndex =
                Number.isInteger(
                    data?.pageIndex
                )
                    ? data.pageIndex
                    : board.currentPage;


            if (
                !board.pages[pageIndex]
            ) {

                return;

            }


            board.pages[
                pageIndex
            ].drawings = [];


            board.updatedAt =
                Date.now();
            scheduleBoardPersist(board);


            socket.to(
                socket.boardId
            ).emit(
                "canvas-clear",
                {

                    pageIndex

                }
            );

        }
    );


    // ========================================================
    // DISCONNECTING
    // ========================================================
    //
    // IMPORTANT:
    // Use "disconnecting", not "disconnect", because the
    // socket is still inside the room at this point.
    //

    socket.on(
        "disconnecting",
        () => {

            const boardId =
                socket.boardId;

            const username =
                socket.username ||
                "Unknown User";


            if (!boardId) {
                return;
            }


            // Get remaining users BEFORE socket leaves
            const room =
                io.sockets.adapter.rooms.get(
                    boardId
                );


            const remainingUsers = [];


            if (room) {

                for (const socketId of room) {

                    if (
                        socketId === socket.id
                    ) {
                        continue;
                    }


                    const userSocket =
                        io.sockets.sockets.get(
                            socketId
                        );


                    if (
                        userSocket?.username
                    ) {

                        remainingUsers.push(
                            userSocket.username
                        );

                    }

                }

            }


            console.log(
                `${username} left board ${boardId}`
            );


            console.log(
                "Remaining users:",
                remainingUsers
            );


            socket.to(
                boardId
            ).emit(
                "user-left",
                {

                    username,

                    userCount:
                        remainingUsers.length,

                    users:
                        remainingUsers

                }
            );

        }
    );


    // ========================================================
    // CURSOR MOVE & LEAVE SYNC
    // Relays one validated cursor event per movement to collaborators.
    // ========================================================

    socket.on(
        "cursor-move",
        (data) => {
            if (!socket.boardId || !data || typeof data !== "object") return;

            const x = Number(data.x);
            const y = Number(data.y);

            if (!Number.isFinite(x) || !Number.isFinite(y)) return;

            socket.to(
                socket.boardId
            ).emit(
                "cursor-move",
                {
                    socketId: socket.id,
                    username: socket.username || data.username || "Collaborator",
                    x,
                    y,
                    color: data.color || null,
                    visible: data.visible !== false
                }
            );
        }
    );

    socket.on(
        "cursor-leave",
        () => {
            if (!socket.boardId) return;

            socket.to(
                socket.boardId
            ).emit(
                "cursor-leave",
                {
                    socketId: socket.id,
                    username: socket.username
                }
            );
        }
    );

    socket.on(
        "user-profile-sync",
        (data) => {
            if (!socket.boardId || !data) return;
            socket.profileIdx = String(data.profileIdx || "1");
            socket.to(socket.boardId).emit("user-profile-sync", data);
        }
    );

    // ========================================================
    // DISCONNECT
    // ========================================================

    socket.on(
        "disconnect",
        (reason) => {

            console.log(
                `Socket disconnected: ${socket.id}`
            );

            console.log(
                "Reason:",
                reason
            );

            if (socket.boardId) {
                const users = getBoardUsers(socket.boardId);

                socket.to(
                    socket.boardId
                ).emit(
                    "user-left",
                    {
                        username: socket.username,
                        socketId: socket.id,
                        userCount: users.length,
                        users: users
                    }
                );

                socket.to(
                    socket.boardId
                ).emit(
                    "cursor-leave",
                    {
                        socketId: socket.id,
                        username: socket.username
                    }
                );
            }

        }
    );

});


// ============================================================
// SANITIZE PAGE ARRAY
// ============================================================

function sanitizePages(pages) {

    if (!Array.isArray(pages)) {

        return [
            {
                id: "page-1",
                height: 700,
                drawings: [],
                objects: []
            }
        ];

    }


    return pages.map(
        (page, index) => {

            const safePage =
                page &&
                typeof page === "object"
                    ? page
                    : {};


            const height =
                Number(safePage.height);


            return {

                id:
                    typeof safePage.id === "string"
                        ? safePage.id
                        : `page-${index + 1}`,

                height:
                    Number.isFinite(height)
                        ? Math.max(
                            300,
                            Math.min(
                                height,
                                100000
                            )
                        )
                        : 700,

                canvasData:
                    typeof safePage.canvasData === "string"
                        ? safePage.canvasData
                        : null,

                drawings:
                    Array.isArray(
                        safePage.drawings
                    )
                        ? safePage.drawings
                            .map(
                                sanitizeDrawing
                            )
                            .filter(Boolean)
                        : [],

                objects:
                    Array.isArray(
                        safePage.objects
                    )
                        ? safePage.objects
                            .map(
                                sanitizeObject
                            )
                            .filter(Boolean)
                        : []

            };

        }
    );

}


// ============================================================
// SANITIZE OBJECT
// ============================================================

function sanitizeObject(object) {

    if (
        !object ||
        typeof object !== "object"
    ) {

        return null;

    }


    const clean = {
        ...object
    };


    // --------------------------------------------------------
    // ID
    // --------------------------------------------------------

    if (
        typeof clean.id !== "string" ||
        !clean.id.trim()
    ) {

        clean.id =
            `object-${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 9)}`;

    }


    // --------------------------------------------------------
    // OBJECT TYPE
    // --------------------------------------------------------

    if (
        typeof clean.type !== "string"
    ) {

        clean.type = "unknown";

    }


    // --------------------------------------------------------
    // POSITION
    // --------------------------------------------------------

    if (
        clean.x !== undefined
    ) {

        const x =
            Number(clean.x);

        clean.x =
            Number.isFinite(x)
                ? x
                : 0;

    }


    if (
        clean.y !== undefined
    ) {

        const y =
            Number(clean.y);

        clean.y =
            Number.isFinite(y)
                ? y
                : 0;

    }


    return clean;

}


// ============================================================
// SANITIZE COMPLETE BOARD
// ============================================================

function sanitizeBoardState(
    incoming,
    existingBoard
) {

    const board =
        createDefaultBoard(
            existingBoard.boardId
        );


    // --------------------------------------------------------
    // TITLE
    // --------------------------------------------------------

    if (
        typeof incoming.title === "string"
    ) {

        board.title =
            incoming.title;

    }


    // --------------------------------------------------------
    // CANVAS STYLE
    // --------------------------------------------------------

    const validStyles = [
        "blank",
        "grid",
        "dots",
        "lines"
    ];


    if (
        validStyles.includes(
            incoming.canvasStyle
        )
    ) {

        board.canvasStyle =
            incoming.canvasStyle;

    }


    // --------------------------------------------------------
    // CURRENT PAGE
    // --------------------------------------------------------

    if (
        Number.isInteger(
            incoming.currentPage
        )
    ) {

        board.currentPage =
            Math.max(
                0,
                incoming.currentPage
            );

    }


    // --------------------------------------------------------
    // PAGES
    // --------------------------------------------------------

    board.pages =
        sanitizePages(
            incoming.pages
        );


    if (
        board.currentPage >=
        board.pages.length
    ) {

        board.currentPage =
            board.pages.length - 1;

    }


    board.updatedAt =
        Date.now();


    return board;

}


// ============================================================
// START SERVER
// ============================================================

const PORT = Number(process.env.PORT) || 3000;
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/livecanvas";

async function startServer() {
    try {
        await mongoose.connect(MONGODB_URI);
        console.log("MongoDB connected.");

        server.listen(PORT, () => {
            console.log("============================================");
            console.log("        LIVE CANVAS SERVER");
            console.log("============================================");
            console.log(`Server running at: http://localhost:${PORT}`);
            console.log(`Boards in memory: ${boards.size}`);
            console.log("Socket.IO: READY");
            console.log("MongoDB persistence: READY");
            console.log("============================================");
        });
    } catch (error) {
        console.error("Could not connect to MongoDB:", error.message);
        process.exit(1);
    }
}

startServer();

// Best-effort flush of pending board saves during graceful shutdown.
async function shutdown(signal) {
    console.log(`${signal} received. Shutting down LiveCanvas...`);
    for (const timer of boardPersistTimers.values()) clearTimeout(timer);
    boardPersistTimers.clear();

    try {
        const writes = [];
        for (const board of boards.values()) {
            writes.push(Board.updateOne(
                { boardId: board.boardId },
                { $set: {
                    boardId: board.boardId,
                    title: board.title || "",
                    canvasStyle: board.canvasStyle || "blank",
                    currentPage: board.currentPage || 0,
                    pages: board.pages || [],
                    updatedAt: board.updatedAt || Date.now()
                } },
                { upsert: true }
            ));
        }
        await Promise.all(writes);
    } catch (error) {
        console.error("Error during final board save:", error.message);
    }

    await mongoose.disconnect();
    server.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
