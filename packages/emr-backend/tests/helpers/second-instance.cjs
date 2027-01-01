// A second copy of the API (another "application instance") on its own port, sharing the test database.
// Serves /api/auth and the live socket. Prints its port on stdout.
const http = require('node:http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { wsManager } = require('../../dist/lib/wsManager');
const app = express(); app.use(express.json());
app.use('/api/auth', require('../../dist/controllers/authController').default);
const server = http.createServer(app);
wsManager.init(new WebSocketServer({ server, path: '/ws' }));
server.listen(0, () => process.stdout.write(String(server.address().port) + '\n'));
