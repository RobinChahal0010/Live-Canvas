# LiveCanvas

LiveCanvas is a real-time collaborative whiteboard for turning ideas into shared visual work. It combines a React project dashboard with a multi-user canvas where collaborators can draw, add objects, move around the board, and see one another’s cursors as they work.

The application uses React and Vite for a component-based user interface, React Router for client-side navigation, and an Express and Socket.IO server for live board synchronization. Vite provides the development server and builds the production frontend.

## Highlights

- Create a named board and select a blank, grid, dotted, or lined canvas.
- Join an existing board with its shareable board code.
- Draw with pen, highlighter, and eraser tools, with selectable colours and stroke widths.
- Add and edit text, sticky notes, shapes, images, and table-style objects.
- Select, drag, update, and delete objects on the canvas.
- Pan and zoom the workspace, extend pages, and use undo/redo controls.
- See connected collaborators, their assigned avatars, and their live cursor positions.
- Search and sort MongoDB-backed boards by recency, name, or age.
- Store authentication in browser storage, board data in MongoDB, and live state on the server.

## User journey

```mermaid
flowchart TD
    A[Open LiveCanvas React app] --> B{Signed in?}
    B -- No --> C[Create an account or log in]
    C --> D[Saved Boards dashboard]
    B -- Yes --> D
    D --> E{Start a board}
    E -- Create --> F[Set board name and canvas style]
    E -- Join --> G[Enter shared board code]
    F --> H[Open React canvas]
    G --> H
    H --> I[Draw, add objects, pan, zoom, and edit]
    I --> J[Socket.IO synchronizes changes]
    J --> K[Collaborators receive the update]
```

## Collaboration flow

```mermaid
sequenceDiagram
    participant A as Collaborator A
    participant S as LiveCanvas server
    participant B as Collaborator B

    A->>S: Join board with board code
    S-->>A: Current board state and collaborators
    B->>S: Join the same board
    S-->>A: User joined
    S-->>B: Current board state and collaborators
    A->>S: Drawing, object, page, cursor, or style update
    S-->>B: Broadcast board update
    B->>S: Board interaction
    S-->>A: Broadcast board update
```

## Pages

| Page | React route | Main capabilities |
| --- | --- | --- |
| Landing | `/` and `/home` | Introduces LiveCanvas and directs visitors to authentication or saved boards. |
| Sign-up | `/signup` | Validates a name, email, and password; creates the account and starts a browser session. |
| Login | `/login` | Authenticates credentials and takes the user to the Saved Boards dashboard. |
| Saved Boards | `/saved` | Creates or joins boards, chooses canvas styles, searches boards, sorts projects, and manages the account menu. |
| Room | `/room` | Creates a shareable room link or joins a room by code after authentication. |
| Canvas | `/board`, `/canvas`, or `/?board=<code>` | Provides drawing tools, object editing, sharing, collaborators, live cursors, navigation, zoom, and synchronization. |

## Canvas capabilities

### Drawing and editing

- **Pen, highlighter, and eraser:** choose a tool, select a colour, and adjust the stroke width.
- **Objects:** create text, sticky notes, shapes, images, and table-style content; then select, move, update, or delete them.
- **History:** undo and redo supported canvas actions.
- **Navigation:** pan the canvas and use the zoom controls to focus on the relevant part of a board.
- **Canvas styles:** use blank, grid, dotted, or lined backgrounds to match the task.
- **Pages:** board state includes pages and page resizing/extension so a board can grow with the work.

### Live collaboration

- A board code identifies the shared board session.
- The server tracks board title, canvas style, current page, drawings, and objects in memory. Zoom is a local viewer preference.
- Socket.IO broadcasts drawing, object, page, document-state, canvas-style, cursor, and collaborator updates to other users in the same board.
- Collaborators receive a deterministic cursor colour and an avatar assignment for easier visual identification.

## Architecture

```mermaid
flowchart LR
    U[Browser] --> UI[React components and React Router]
    UI <--> LS[localStorage and sessionStorage]
    UI <--> IO[Socket.IO client]
    IO <--> S[Express + Socket.IO server]
    S <--> R[MongoDB board rooms]
    R <--> C[Other connected browsers]
```

### Frontend

- React components in `frontend/src/pages/` define the landing, authentication, dashboard, room, and canvas experiences.
- `frontend/src/App.jsx` configures React Router routes and wraps the app with the shared cursor context.
- `frontend/src/styles/` provides component styles for the landing page, authentication, dashboard, canvas, and custom cursor.
- `frontend/src/pages/CanvasPage.jsx` owns canvas tools, object state, React state, board controls, and Socket.IO client events.
- `frontend/src/context/` and `frontend/src/components/` provide shared cursor behaviour and rendering.

### Backend

- `backend/server.js` exposes the Express API and Socket.IO server, and serves the built React app when `frontend/dist/` exists.
- Board sessions are cached in memory and persisted to MongoDB.
- Signup, login, upload management, and Socket.IO connections are authenticated by the backend with bcrypt-hashed passwords and JWTs.
- Multer stores uploaded files in `backend/uploads/`; MongoDB stores their metadata.
- `GET /health` reports server status, the number of active board sessions, and the current server time.

## Backend implementation reference

### HTTP server and runtime

The backend is a Node.js application using Express and Socket.IO.

- Express exposes authentication, board, upload, file, and health routes. Vite serves the frontend during development; the backend serves `frontend/dist/` when a production build is present.
- `express.json({ limit: "10mb" })` is enabled for JSON request bodies.
- Socket.IO uses the same HTTP server as Express and accepts configured frontend origins through CORS middleware.
- `GET /health` returns `{ status, service, boards, time }`, which is useful for checking that the process is alive.
- The default port is `3000`.

### In-memory board model

The server holds active boards in a `Map` named `boards`. Each board is keyed by its board code and includes:

```text
boardId, title, canvasStyle, currentPage, pages, updatedAt
```

Each page contains its own `id`, `height`, optional `canvasData`, `drawings`, and `objects`. This design isolates collaborative state by board code while keeping every active board available to connected Socket.IO clients.

MongoDB stores board pages and object state, including normalized image annotation strokes. The in-memory map is a cache; boards are loaded from MongoDB when users join and writes are debounced. Uploaded file bytes remain on disk in `backend/uploads/`.

### Socket.IO rooms and synchronization

When a browser emits `join-room`, the server validates its board code and display name, creates or loads the board, and joins the socket to a Socket.IO room named after that board code. The joining client receives the current board state and collaborator list; other members receive a user-joined update.

The server maintains and broadcasts collaboration events for:

- drawing segments and canvas styles;
- document and full-board state updates;
- object creation, updates, and deletion;
- page changes, additions, and resizing;
- canvas clearing;
- cursor movement and cursor departure;
- user join, leave, and profile updates.

Events are broadcast to the other sockets in the same board room, keeping separate board codes isolated from one another.

### Validation and sanitization

The server does not blindly store all incoming socket data. It currently performs the following checks before accepting board updates:

- Board IDs must be non-empty strings of at most 100 characters.
- Usernames are trimmed, required, and truncated to 100 characters.
- Canvas styles are limited to `blank`, `grid`, `dots`, and `lines`.
- Drawing coordinates must be finite numbers; tools are limited to pen, eraser, highlighter, and light pen; line width is clamped from 1 to 100.
- Zoom is clamped from 50% to 200%.
- Page height is clamped from 300 to 100,000 pixels.
- Page arrays, drawing operations, and object positions are sanitized before full board state is stored.
- Cursor coordinates must be finite numbers before they are relayed.

Socket.IO requires a valid backend-issued JWT before accepting a connection. A valid room code grants access to that collaborative room. Upload, file-list, and file-delete APIs also require a JWT; file metadata listing and deletion are scoped to the authenticated uploader.

## Data and persistence

### Browser local storage

`localStorage` persists for the current browser profile until the user clears site data. LiveCanvas uses it for client-side session and cache state:

| Key | Value stored | Purpose |
| --- | --- | --- |
| `token` | Backend-issued JWT | Sent to protected HTTP and Socket.IO endpoints; the backend verifies it. |
| `loggedInUser` | `{ name, email }` | Display cache only; it is not an authorization credential. |
| `savedBoards` | Legacy board metadata | Kept for compatibility by selected React utilities and migration cleanup. |
| `userProfilePicIdx` | Profile-image number | Keeps a consistent generated profile image for the user. |

Board summaries and document state are primarily stored in MongoDB. React utilities use browser storage for authentication and temporary navigation context.

### Session retention

`sessionStorage` is scoped to the current browser tab/session and normally clears when that session ends. The app uses it for navigation context rather than long-term data:

| Key | Purpose |
| --- | --- |
| `currentBoardId` | Identifies the board the user most recently opened. |
| `currentBoardName` | Preserves the current board title while moving between pages. |
| `currentCanvasStyle` | Carries the selected canvas style into the board flow. |
| `roomId` | Keeps the current room context for room-based entry. |

Authentication is enforced by backend routes and Socket.IO middleware. The browser’s saved user object is only presentation data; protected operations require a valid bearer JWT.

### Password handling

Passwords are hashed on the backend with bcrypt. Signup and login issue a JWT that expires after seven days; `/api/auth/me`, protected file APIs, and Socket.IO verify that token server-side. The JWT is stored by the React client in `localStorage`, so production deployments should use HTTPS and consider an httpOnly cookie-based session if protection from script access is required.

### What is and is not persisted

| Data | Persistence location | Lifecycle |
| --- | --- | --- |
| React account session | Browser `localStorage` | Survives reloads and browser restarts until explicitly cleared. |
| Current navigation context | Browser `sessionStorage` | Intended for the active tab/session. |
| Boards and memberships | MongoDB | Persists until deleted or removed from the database. |
| Active collaborative board | Server memory | Available to connected clients and refreshed from MongoDB after restart. |
| Socket connection / room membership | Socket.IO server memory | Exists only while the client connection is open. |

## Project structure

```text
Live-Canvas/
├── assets/                 # Logos, illustrations, profile images, and stickers
├── backend/
│   ├── package.json        # Backend dependencies and start command
│   ├── routes/             # Authentication and board REST routes
│   ├── models/             # MongoDB models
│   ├── middleware/         # JWT verification middleware
│   └── server.js           # Express + Socket.IO collaboration server
├── frontend/
│   ├── package.json        # React and Vite dependencies
│   ├── vite.config.js      # Vite dev server and API proxy configuration
│   └── src/
│       ├── App.jsx         # React Router application routes
│       ├── main.jsx        # React DOM entry point
│       ├── components/     # Shared React components
│       ├── context/        # Shared React context
│       ├── hooks/          # Shared React hooks
│       ├── pages/          # Landing, auth, dashboard, room, and canvas pages
│       └── styles/         # Page and component styles
└── package.json            # Workspace convenience scripts
```

## Screenshots

### Home page

<img width="1889" height="934" alt="image" src="https://github.com/user-attachments/assets/f2e783b6-de18-4f91-810d-fa101e451bff" />


### Login page

<img width="1903" height="928" alt="image" src="https://github.com/user-attachments/assets/e285a1b2-f326-4396-ae0d-363bb3d47925" />


### Sign-up page

<img width="1904" height="934" alt="image" src="https://github.com/user-attachments/assets/3edb9b08-ea34-43fb-8f83-ef235b474a64" />


### Room page

<img width="1906" height="933" alt="image" src="https://github.com/user-attachments/assets/ae7c349d-c158-4de4-b403-04698b99ba8f" />


### Saved Boards dashboard

<img width="1911" height="933" alt="saved boards" src="https://github.com/user-attachments/assets/f8700fd0-ff10-4468-afff-72503a7f118d" />


### Collaborative canvas

<img width="1919" height="1079" alt="image" src="https://github.com/user-attachments/assets/4776365a-3461-487f-ae31-f983095ede0b" />


<img width="1919" height="1079" alt="collaboration2" src="https://github.com/user-attachments/assets/02fb5bc3-3ca8-4783-a53f-be6a551f8643" />



## Requirements

- [Node.js](https://nodejs.org/) 20.19 or later
- npm (installed with Node.js)
- MongoDB, available at `MONGODB_URI` (defaults to `mongodb://127.0.0.1:27017/livecanvas`)
- A modern browser with JavaScript enabled

## Run locally

1. Clone or download this repository, then open a terminal in the project root.
2. Install the backend and frontend dependencies:

   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```

   For local development, the backend creates and persists a random JWT secret in the ignored `backend/.jwt-secret` file when `JWT_SECRET` is not set. Set `MONGODB_URI` in `backend/.env` for a non-default MongoDB instance.

3. Start the backend in one terminal:

   ```bash
   cd backend
   npm start
   ```
4. Start the frontend in a second terminal:

   ```bash
   cd frontend
   npm run dev
   ```

5. In development, open [http://localhost:5173](http://localhost:5173) in your browser to use LiveCanvas.
6. Create an account, open a board from **Saved Boards**, and share the board code with another browser session to try real-time collaboration.

### Useful local URLs

| URL | Description |
| --- | --- |
| `http://localhost:5173/` | React landing page |
| `http://localhost:3000/health` | JSON health/status response |
| `http://localhost:5173/login` | React login page |
| `http://localhost:5173/signup` | React registration page |
| `http://localhost:5173/saved` | Saved Boards dashboard |

## Development notes

- Vite runs the React frontend on port `5173` and proxies API, upload, health, and Socket.IO traffic to the backend on port `3000`.
- To serve a production frontend locally, run `npm run build:frontend` and then `npm start`; the backend will serve `frontend/dist/`.
- Restarting the Node.js server clears active in-memory boards. MongoDB-backed boards and accounts remain available after restart.
- For a clean local demo, clear the browser’s site storage and restart the backend.

## License

This project is licensed under the MIT License.
