Backend setup

1. Install dependencies

   npm install

2. Create MySQL database

   - Edit `init.sql` if needed, then run it in your MySQL client, or create a database named `lets_chat` and ensure the user has permissions.

3. Start server

   DB configuration can be provided via env variables: DB_HOST, DB_USER, DB_PASS, DB_NAME

   npm start

Endpoints

- GET /api/users?q=  - list users, optional search
- POST /api/users    - body { name } -> creates user with easy id
- POST /api/users/ping - body { id } -> update last_seen
- GET /api/messages  - list recent messages
- POST /api/messages - body { user_id, name, message }
