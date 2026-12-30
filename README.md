# Martec Tracker Gare

Applicazione statica pronta per essere pubblicata come sito e sincronizzata tra piu utenti tramite Supabase.

## Cosa e cambiato

- Il file principale della web app ora e `index.html`, cosi GitHub Pages puo pubblicarlo direttamente.
- L'app continua a funzionare in locale anche senza database esterno.
- Se configuri Supabase, i dati di `gare`, `aggiudicate`, `offerte` e i metadati dei `portali` vengono sincronizzati tra tutti gli utenti che aprono il link.
- Le credenziali dei portali (`username` e `password`) sono condivise nel workspace autenticato e non devono essere accessibili senza login.

## Configurazione Supabase

1. Crea un progetto su Supabase.
2. Apri il SQL Editor ed esegui il contenuto di [supabase-schema.sql](/Users/gennydericcio/Downloads/Martec%20Tracker%20Gare/supabase-schema.sql).
3. Apri `config.js`.
4. Inserisci:
   - `supabaseUrl`
   - `supabaseAnonKey`
5. Salva il file.

Puoi usare [config.example.js](/Users/gennydericcio/Downloads/Martec%20Tracker%20Gare/config.example.js) come riferimento.

## Pubblicazione su GitHub Pages

1. Crea un repository GitHub e carica tutto il contenuto della cartella.
2. Verifica che il file principale sia [index.html](/Users/gennydericcio/Downloads/Martec%20Tracker%20Gare/index.html).
3. In GitHub vai su `Settings` -> `Pages`.
4. Come source scegli il branch principale e la root del repository.
5. Attendi la pubblicazione del sito e apri il link generato da GitHub Pages.

Il file `.nojekyll` e gia incluso per evitare trasformazioni indesiderate durante il deploy statico.

## Monitor Gare — nuovo pannello

Il monitor comprende una panoramica dei portali e degli avvisi, una pagina per portale e una scheda per gara. Distingue pubblicazione, prima rilevazione e aggiornamenti. I risultati poco pertinenti restano consultabili; le gare con lo stesso CIG vengono accorpate conservando le fonti.

I controlli sono configurati alle **09:00, 13:00 e 17:00 Europe/Rome**, tutti i giorni. La schedulazione può subire ritardi. Gli errori temporanei hanno fino a due tentativi aggiuntivi; credenziali errate e richieste interattive non vengono ritentate. I portali SPID/OTP/conferma interattiva sono esclusi dal monitor e restano nella sezione Portali.

**Stato: monitor pubblicato e collegato, integrazione delle fonti ancora parziale.** Sono state verificate raccolte reali CNR, FareAppalti e sei procedure pubbliche ASI. Il controllo mirato del 30 dicembre ha raccolto nuovamente 16 risultati FareAppalti e sette AQP. Il workflow è attivo alle 9/13/17 Europe/Rome. START va in timeout dal server; l’accesso SINTEL è riuscito, con avviso di iscrizione scaduta da aggiornare manualmente; La copertura degli elenchi AQP resta parziale. Aree riservate e allegati non ancora verificati restano segnalati come incompleti. I portali con identità digitale, OTP o CAPTCHA vengono gestiti manualmente. Vedi [stato e limiti del monitor](docs/monitor-gare.md).

Per attivare:

1. Accedere al progetto Supabase indicato in `config.js` e applicare `supabase-monitor.sql` dopo lo schema base. Il progetto non risulta accessibile dalle connessioni di questa sessione.
2. Verificare che il bucket `monitor-documents` sia privato e che le policy consentano la lettura solo ai membri del relativo workspace.
3. Verificare i collegamenti in `monitor-gare.config.json` e l'inventario reale della sezione Portali. Non inserire password nel file di configurazione.
4. Installare con `npm ci`; per eseguire lo scanner in locale installare Chromium con `npx playwright install chromium`.
5. Nel repository GitHub verificare i secret `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`. Le credenziali portale vengono lette dal workspace autenticato dal solo scanner; i secret FareAppalti restano un fallback.
6. Pubblicare i file aggiornati e il workflow, eseguire un controllo manuale e verificare stato, risultati, documenti e notifiche prima di considerare attiva l'automazione.

I risultati automatici sono in `monitor_data`, separati dal JSON operativo `app_state`; lo scanner non riscrive gare, offerte o modifiche degli utenti. Le preferenze “Da seguire” e l'importazione continuano a usare la sincronizzazione esistente. L'interfaccia rilegge i risultati ogni minuto quando la pagina è visibile.

Le copie documentali vengono scaricate solo per gare seguite/importate, con limiti di 500 MiB per l'archivio del monitor, 10 MiB per file e 30 tentativi di download per portale/esecuzione. Nessuna cancellazione automatica delle copie. I link originali restano consultabili quando un file è esterno, troppo grande o non scaricabile. Non vengono attivati piani a pagamento; le quote complessive del progetto devono essere controllate prima dell'attivazione.

Dettagli e limiti: [docs/monitor-gare.md](docs/monitor-gare.md).

Per una **anteprima funzionale con dati di prova**, senza backend e senza credenziali:

```sh
npm run preview
```

Aprire `/tmp/martec-monitor-preview.html`. L'anteprima usa memoria temporanea e non salva modifiche. I collegamenti documentali dimostrativi non rappresentano documenti reali.

Verifica: `npm test` include test del modello, DOM dell'interfaccia e regressioni sulla sincronizzazione. Dashboard e scheda gara sono state controllate anche in Safari desktop e modalità responsive 402×874, con dati di prova. La copertura dei portali richiede inoltre le prove reali descritte nella documentazione.

## Nota importante sulla sicurezza

Questa configurazione e pensata per una web app condivisa tramite link senza backend privato dedicato.

- I dati condivisi richiedono un utente autenticato e autorizzato nel workspace. Le vecchie policy anonime vengono rimosse dallo schema.
- Le password dei portali fanno parte dei dati condivisi: trattare backup e cache come informazioni riservate.
- Non inserire mai una chiave `service_role` nel frontend. Lo scanner la usa solo nei secret di GitHub Actions.

## Verifica sincronizzazione

Esegui `node tests/cloud-sync.test.cjs` per verificare coda dei salvataggi, snapshot immutabili, timeout, errori di rete, recupero e conflitti.

`supabase-sync-hardening.sql` documenta il timeout di 30 secondi e la rimozione dell'accesso anonimo applicati il 7 ottobre 2026. Non modifica i dati del workspace. Non e necessario rieseguirlo durante un normale deploy del sito.

Il pulsante di sincronizzazione permette di riprovare una richiesta fallita. Se il cloud e cambiato rispetto alla copia locale, il recupero viene bloccato per evitare sovrascritture. Le quote del piano gratuito restano in vigore; gli allegati incorporati nel JSON devono essere separati dai dati per ridurre ulteriormente traffico e carico.

La cache IndexedDB conserva gli snapshot completi, inclusi gli allegati, anche quando localStorage e pieno. Gli snapshot sono separati per workspace e utente. Una cache piu vecchia delle modifiche pendenti non viene applicata; se nessuna copia completa e disponibile, il recupero automatico si ferma. Inizialmente i salvataggi restano bloccati finche non e stata verificata la copia cloud.

Le registrazioni pubbliche sono disabilitate in Supabase. Gli amministratori possono invitare nuovi utenti dal dashboard. I backup locali in `.local-backups/` non devono essere pubblicati.
