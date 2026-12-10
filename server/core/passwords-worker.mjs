// Thread de calcul des mots de passe (voir passwords.mjs) : un calcul à la fois, sans bloquer le serveur.
import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

parentPort.on('message', ({ id, op, pass, hash }) => {
	try {
		parentPort.postMessage({ id, r: op === 'hash' ? bcrypt.hashSync(pass, 10) : bcrypt.compareSync(pass, hash) });
	} catch (e) {
		parentPort.postMessage({ id, err: String(e?.message || e) });
	}
});
