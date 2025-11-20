import { WebSocketServer } from 'ws';

const PORT = process.env.PORT ? Number(process.env.PORT) : 7070;

/** @type {Record<string, any>} */
let lobbies = {};

function generateId(prefix = 'id') {
	return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function snapshot() {
	return { type: 'snapshot', lobbies };
}

const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws) => {
	ws.on('message', (data) => {
		let msg;
		try {
			msg = JSON.parse(String(data));
		} catch {
			return;
		}
		switch (msg.type) {
			case 'hello': {
				ws.send(JSON.stringify(snapshot()));
				break;
			}
			case 'createLobby': {
				const id = msg.lobbyId || generateId('lobby');
				const leader = { ...msg.leader, isLeader: true };
				// Enforce unique name (case-insensitive)
				const nameLc = String(msg.name || '').trim().toLowerCase();
				const exists = Object.values(lobbies).some(
					(l) => l.name.trim().toLowerCase() === nameLc,
				);
				if (exists) {
					ws.send(
						JSON.stringify({
							type: 'error',
							code: 'DUPLICATE_NAME',
							message: 'A lobby with this name already exists.',
						}),
					);
					break;
				}
				lobbies[id] = {
					id,
					name: msg.name,
					createdAt: Date.now(),
					leaderId: leader.id,
					drivers: { [leader.id]: leader },
					alerts: {},
					password: msg.password ? String(msg.password) : undefined,
				};
				broadcast(snapshot());
				break;
			}
			case 'joinLobby': {
				const lobby = lobbies[msg.lobbyId];
				if (!lobby) break;
				// If lobby has password, require it
				if (lobby.password) {
					if (!msg.password || String(msg.password) !== lobby.password) {
						ws.send(
							JSON.stringify({
								type: 'error',
								code: 'INVALID_PASSWORD',
								message: 'Incorrect lobby password.',
							}),
						);
						break;
					}
				}
				lobby.drivers[msg.driver.id] = msg.driver;
				// Acknowledge to the joiner
				ws.send(
					JSON.stringify({
						type: 'joinAccepted',
						lobbyId: msg.lobbyId,
						driver: msg.driver,
					}),
				);
				broadcast(snapshot());
				break;
			}
			case 'leaveLobby': {
				const lobby = lobbies[msg.lobbyId];
				if (!lobby) break;
				delete lobby.drivers[msg.driverId];
				broadcast(snapshot());
				break;
			}
			case 'updateDriverLocation': {
				const lobby = lobbies[msg.lobbyId];
				if (!lobby) break;
				const d = lobby.drivers[msg.driverId];
				if (d) {
					lobby.drivers[msg.driverId] = {
						...d,
						location: msg.location,
						lastUpdatedAt: Date.now(),
					};
					// Could optimize by broadcasting delta, but send snapshot for simplicity
					broadcast(snapshot());
				}
				break;
			}
			case 'setWaypoint': {
				const lobby = lobbies[msg.lobbyId];
				if (!lobby) break;
				lobby.waypoint = msg.waypoint;
				broadcast(snapshot());
				break;
			}
			case 'addAlert': {
				const lobby = lobbies[msg.lobbyId];
				if (!lobby) break;
				lobby.alerts[msg.alert.id] = msg.alert;
				broadcast(snapshot());
				break;
			}
			case 'removeAlert': {
				const lobby = lobbies[msg.lobbyId];
				if (!lobby) break;
				delete lobby.alerts[msg.alertId];
				broadcast(snapshot());
				break;
			}
			case 'disbandLobby': {
				delete lobbies[msg.lobbyId];
				broadcast(snapshot());
				break;
			}
			default:
				break;
		}
	});
});

function broadcast(msg) {
	const data = JSON.stringify(msg);
	for (const client of wss.clients) {
		try {
			client.send(data);
		} catch {
			// ignore
		}
	}
}

console.log(`SwitherSync ws server running on ws://0.0.0.0:${PORT}`);


