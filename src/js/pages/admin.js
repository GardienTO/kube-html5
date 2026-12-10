// Page « Administration » (admin.html) : vérifie le compte, puis charge le panneau (js/admin.js).
import { siteChrome, requireRegistered, siteReady } from '../site.js';
await siteReady;
if (requireRegistered()) {
	siteChrome({ active: 'admin' });
	import('../admin.js');
}
