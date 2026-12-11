const express = require("express");
const Board = require("../models/Board");
const { verifyToken } = require("../middleware/auth");

const router = express.Router();

const VALID_STYLES = ["blank", "grid", "dots", "lines"];
const BOARD_COLOR_COUNT = 6;

function normalizeStyle(style) {
    const cleaned = typeof style === "string" ? style.trim().toLowerCase() : "blank";
    if (cleaned === "plain") return "blank";
    return VALID_STYLES.includes(cleaned) ? cleaned : "blank";
}

function formatBoardSummary(board) {
    return {
        id: board.boardId,
        name: board.title || board.boardId,
        canvasStyle: board.canvasStyle || "blank",
        colorIndex: typeof board.colorIndex === "number" ? board.colorIndex : 0,
        created: board.createdAt || board.updatedAt || Date.now(),
        updated: board.updatedAt || Date.now()
    };
}

async function generateUniqueBoardId() {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    for (let attempt = 0; attempt < 20; attempt++) {
        const boardId = Array.from({ length: 8 }, () =>
            alphabet[Math.floor(Math.random() * alphabet.length)]
        ).join("");
        const exists = await Board.exists({ boardId });
        if (!exists) return boardId;
    }
    return `B${Date.now().toString(36).toUpperCase()}`;
}

// GET /api/boards - list boards owned or joined by the authenticated user
router.get("/", verifyToken, async (req, res) => {
    try {
        const userId = String(req.user.userId);
        const docs = await Board.find({
            $or: [{ ownerId: userId }, { members: userId }]
        })
            .select("boardId title canvasStyle colorIndex createdAt updatedAt -_id")
            .sort({ createdAt: -1, updatedAt: -1 })
            .lean();

        return res.json({
            success: true,
            boards: docs.map(formatBoardSummary)
        });
    } catch (error) {
        console.error("Failed to fetch boards:", error);
        return res.status(500).json({ success: false, error: "Could not load boards." });
    }
});

// POST /api/boards - create a new board in MongoDB
router.post("/", verifyToken, async (req, res) => {
    try {
        const userId = String(req.user.userId);
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        if (!name) {
            return res.status(400).json({ success: false, error: "Board name is required." });
        }

        const canvasStyle = normalizeStyle(req.body?.canvasStyle);
        const boardId = await generateUniqueBoardId();
        const existingCount = await Board.countDocuments({
            $or: [{ ownerId: userId }, { members: userId }]
        });
        const now = Date.now();

        const created = await Board.create({
            boardId,
            title: name,
            canvasStyle,
            ownerId: userId,
            members: [userId],
            colorIndex: existingCount % BOARD_COLOR_COUNT,
            currentPage: 0,
            pages: [
                {
                    id: "page-1",
                    height: 700,
                    canvasData: null,
                    drawings: [],
                    objects: []
                }
            ],
            createdAt: now,
            updatedAt: now
        });

        return res.status(201).json({
            success: true,
            board: formatBoardSummary(created)
        });
    } catch (error) {
        console.error("Failed to create board:", error);
        return res.status(500).json({ success: false, error: "Could not create board." });
    }
});

// POST /api/boards/join - join an existing board or register one by code in MongoDB
router.post("/join", verifyToken, async (req, res) => {
    try {
        const userId = String(req.user.userId);
        const rawCode = typeof req.body?.boardId === "string" ? req.body.boardId : "";
        const boardId = rawCode.replace(/[^a-z0-9]/gi, "").toUpperCase();
        if (!boardId || boardId.length > 100) {
            return res.status(400).json({ success: false, error: "Invalid board code." });
        }

        let board = await Board.findOne({ boardId });
        if (board) {
            if (!Array.isArray(board.members) || !board.members.includes(userId)) {
                await Board.updateOne(
                    { boardId },
                    { $addToSet: { members: userId } }
                );
            }
            return res.json({
                success: true,
                board: formatBoardSummary(board)
            });
        }

        const canvasStyle = normalizeStyle(req.body?.canvasStyle);
        const existingCount = await Board.countDocuments({
            $or: [{ ownerId: userId }, { members: userId }]
        });
        const now = Date.now();

        board = await Board.create({
            boardId,
            title: boardId,
            canvasStyle,
            ownerId: userId,
            members: [userId],
            colorIndex: existingCount % BOARD_COLOR_COUNT,
            currentPage: 0,
            pages: [
                {
                    id: "page-1",
                    height: 700,
                    canvasData: null,
                    drawings: [],
                    objects: []
                }
            ],
            createdAt: now,
            updatedAt: now
        });

        return res.status(201).json({
            success: true,
            board: formatBoardSummary(board)
        });
    } catch (error) {
        console.error("Failed to join board:", error);
        return res.status(500).json({ success: false, error: "Could not join board." });
    }
});

module.exports = router;
