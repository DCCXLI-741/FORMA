/* Service worker di Forma
   È un piccolo programma che il telefono tiene da parte e che si mette "in mezzo"
   tra l'app e internet: salva i file dell'app, così Forma si apre anche senza rete.
   Quando cambi versione dell'app, cambia anche il numero qui sotto: il telefono
   scarica i file nuovi e butta la memoria (cache) vecchia. */
const VERSIONE = '2.9.0';
const CACHE = 'forma-v' + VERSIONE;

// File dell'app da salvare subito, alla prima installazione
const FILE_APP = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png'
];

/* 1) INSTALLAZIONE: salva i file dell'app nella cache.
   Ogni file è salvato da solo: se uno manca, gli altri vengono salvati lo stesso. */
self.addEventListener('install', evento => {
  evento.waitUntil(
    caches.open(CACHE)
      // cache:'reload' = scarica sempre dalla rete, non dalla memoria del browser (così non salva file vecchi)
      .then(cache => Promise.all(FILE_APP.map(f => cache.add(new Request(f, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting()) // la nuova versione parte subito
  );
});

/* 2) ATTIVAZIONE: cancella le cache delle versioni vecchie di Forma */
self.addEventListener('activate', evento => {
  evento.waitUntil(
    caches.keys()
      .then(nomi => Promise.all(
        nomi.filter(n => n.startsWith('forma-') && n !== CACHE).map(n => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

/* 3) RICHIESTE: decide da dove prendere ogni file */
self.addEventListener('fetch', evento => {
  const req = evento.request;
  const url = new URL(req.url);

  // Solo letture (GET) dello stesso sito.
  // Tutto il resto (l'AI su api.anthropic.com, la pagina del calendario, Google…)
  // NON passa di qui e NON viene mai salvato: va in rete come sempre.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // Apertura dell'app (navigazione): prima la rete, così hai sempre l'ultima versione.
  // Se la rete non c'è, o è così lenta da non rispondere entro 3,5 secondi, la copia salvata.
  if (req.mode === 'navigate') {
    const copiaSalvata = () => caches.match('index.html').then(r => r || caches.match('./'));
    const dallaRete = fetch(req).then(risposta => {
      if (risposta.ok) {
        const copia = risposta.clone();
        // waitUntil: il service worker resta sveglio finché la copia non è salvata
        // (se la copia salvata ha già risposto, waitUntil non è più permesso: la copia si salva lo stesso)
        const salva = caches.open(CACHE).then(c => c.put('index.html', copia));
        try { evento.waitUntil(salva); } catch (e) {}
        return risposta;
      }
      // risposta "non ok" (per esempio errore 404 o 500 del sito): meglio la copia salvata, se c'è
      return copiaSalvata().then(r => r || risposta);
    });
    // gara tra la rete e un "cronometro" di 3,5 s: vince chi arriva prima
    const limite = new Promise(ok => setTimeout(ok, 3500)).then(copiaSalvata);
    evento.respondWith(
      Promise.race([dallaRete, limite.then(r => r || dallaRete)])
        .catch(() => copiaSalvata())
        .then(r => r || dallaRete)
    );
    return;
  }

  // Altri file dell'app (icone, manifest): prima la cache, poi la rete
  evento.respondWith(
    caches.match(req).then(salvato => {
      if (salvato) return salvato;
      return fetch(req).then(risposta => {
        if (risposta.ok && FILE_APP.some(f => url.pathname.endsWith(f.replace('./', '/')))) {
          const copia = risposta.clone();
          evento.waitUntil(caches.open(CACHE).then(c => c.put(req, copia)));
        }
        return risposta;
      });
    })
  );
});

/* 4) TOCCO SU UNA NOTIFICA: porta Forma in primo piano, o la apre se è chiusa */
self.addEventListener('notificationclick', evento => {
  evento.notification.close();
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(finestre => {
      for (const f of finestre) {
        if ('focus' in f) return f.focus();
      }
      return self.clients.openWindow('./');
    })
  );
});
