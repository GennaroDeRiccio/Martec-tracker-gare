# Monitor Gare — stato e funzionamento

Aggiornato il 30 dicembre 2026. La funzione è pubblicata nel gestionale; l’integrazione completa di ogni area riservata non è ancora conclusa.

## Stato verificato

La query aggregata del 29 dicembre ha verificato **342 risultati automatici**, prima dell’aggiunta di sei procedure ASI. La successiva verifica del gestionale ha mostrato **405 opportunità compreso lo storico precedente**. L’ultima esecuzione programmata verificata (29 dicembre, avviata alle 17:14 italiane) ha restituito 164 risultati CNR e sei ASI. Le prove mirate del 30 dicembre hanno poi restituito sette AQP e nuovamente 16 FareAppalti, verificando anche l’accesso SINTEL. Questi sono conteggi restituiti dagli adattatori, non somme di gare uniche pubblicate oggi. Le raccolte e le aree riservate rimangono parziali.

| Fonti | Stato |
| --- | --- |
| CNR URP | Raccolta e salvataggio effettivi; recupero storico e schede ancora parziali |
| FareAppalti | Il controllo mirato del 30 dicembre ha raccolto nuovamente 16 risultati; i precedenti arresti al login non erano prova di password errata. Stabilità e copertura ancora da completare |
| START | Timeout dal server anche con normali richieste HTTP; nessun login completato |
| ASI | Sei procedure pubbliche raccolte con titoli, scadenze e link diretti verificati nel gestionale; area riservata e allegati ancora parziali |
| AQP | Sette procedure raccolte dalla vista RDO per tutti; Mie RDO senza risultati. Altri elenchi, pagine di dettaglio e allegati ancora parziali |
| SINTEL | Accesso tradizionale riuscito dal runner; lettura procedure ancora parziale. Il portale segnala il modulo di iscrizione scaduto, da aggiornare manualmente |
| Italo | Il portale configurato restituisce 503; ricognizione periodica, lettore gare ancora da completare |
| MePA, Città della Scienza, IIT, C.U.C. | Gestione manuale per identità digitale/interazione richiesta |
| ATAC, ENEA, UniSannio, Ferrara, Trieste, Salerno, Sapienza, Vanvitelli | Gestione manuale: verifica anti-bot visibile; diverse istanze indicano anche SSO obbligatorio |
| EmPULIA | Accesso riuscito, ma lista di attività con presa visione richiesta prima dell’ingresso: gestione manuale |
| EAV | Gestione manuale: il portale richiede una modifica delle credenziali |
| ST / Sicureasy | Documenti e qualifiche fornitore, fuori dalla raccolta gare come confermato dall’utente |
| NTT DATA | Gestione manuale: richiesta conferma a sei cifre dopo login |
| Governatorato Città del Vaticano | Gestione manuale: reCAPTCHA visibile nel login corrente |

Le prove successive e gli identificativi delle esecuzioni sono in [monitor-activation.md](monitor-activation.md). Gli stati di accesso possono cambiare; il pannello mostra l’esito effettivamente salvato, non una copertura teorica.

## Comportamento concordato

Panoramica dei portali automatici con notifiche e promemoria, pagina per portale e scheda per gara. Tutti i risultati restano consultabili; i settori Martec vengono evidenziati. Prima rilevazione, pubblicazione esplicita e variazioni sono distinte. Lo stesso CIG viene accorpato mantenendo provenienze e collegamenti.

Controlli alle **09:00, 13:00 e 17:00 Europe/Rome**, tutti i giorni. Massimo due tentativi aggiuntivi sugli errori temporanei. Errori di credenziali, conferme interattive e struttura della pagina non vengono ripetuti inutilmente. Ogni fonte dispone di un limite di tempo e viene salvata separatamente, così un errore successivo non cancella le raccolte precedenti.

Nessun servizio a pagamento attivato. Notifiche solo nel gestionale. SPID, OTP, CAPTCHA e richieste di modifica credenziali fermano l’automazione; i portali interessati passano alla gestione manuale. Non vengono risolte verifiche anti-bot, cambiate password o inviate offerte.

Il redesign generale resta un lavoro successivo con mockup da approvare. L’interfaccia attuale è provvisoria.

## Date, copertura e documenti

CNR usa l’URP pubblico, distinto da altre aree CNR riservate. Pubblica anche atti relativi ad affidamenti già disposti: un risultato trovato non equivale necessariamente a una gara ancora aperta. La data di protocollo non sostituisce la data di pubblicazione. Le date non disponibili rimangono tali. Anche su Net4market la data di apertura resta distinta dalla pubblicazione. AQP espone il tempo limite per esprimere interesse: viene conservato separatamente dalla scadenza per presentare l’offerta, mostrato nelle schede e ricordato per le gare seguite. L’importazione lo conserva nelle note senza assegnarlo alla scadenza offerte.

CNR ricontrolla le pagine iniziali e riprende il cursore del recupero incompleto. Dopo il recupero, due pagine note consecutive consentono il controllo incrementale. Le gare seguite sono riverificate anche quando escono dalle prime pagine.

FareAppalti usa `/banca-dati/ricerca/` sulla stessa origine del login, riconosce le schede correnti e scorre l’elenco virtuale. Eventuali limiti o allegati non letti mantengono lo stato parziale. Le sezioni di inviti e comunicazioni non hanno ancora una copertura completa verificata.

La ricognizione anonima delle fonti non integrate controlla una volta al giorno la struttura del portale e i requisiti di accesso. Non viene conteggiata come raccolta gare riuscita. La diagnostica degli errori descrive la struttura della pagina e indicatori fissi; non legge valori degli input o stampa credenziali.

Le copie documentali vengono create soltanto per gare seguite/importate: massimo 500 MiB per il monitor, 10 MiB per file, 30 tentativi per fonte/esecuzione. Nessuna cancellazione automatica. ETag e Last-Modified permettono la riverifica; una sostituzione allo stesso URL può produrre una nuova copia e una revisione. File senza dimensione dichiarata o con formati inattesi restano come collegamenti originali. Le quote complessive del progetto comprendono anche le altre funzioni.

## Persistenza e accessi

- `app_state`: credenziali e preferenze esistenti; lo scanner legge senza modificarlo. Il codice EmPULIA viene riconosciuto dalle note già salvate e rimane sul server.
- `monitor_data`: risultati, esiti e cronologia limitata a 200 controlli per workspace. RLS attiva, lettura per membri autorizzati, scrittura solo server.
- `monitor-documents`: bucket privato, percorsi per workspace/gara. La consultazione genera link firmati temporanei di 60 secondi, che non vengono conservati.
- Esecuzioni serializzate e salvataggio con controllo di versione per evitare sovrascritture concorrenti.

Lo schema è stato applicato e verificato sul progetto effettivo `womgimfjiwkzyewtfiup`. Il connettore Supabase della chat non dispone dell’account corretto; Safari ha consentito le verifiche necessarie. Non occorre ripetere la riconnessione per usare il monitor già collegato.

Un controllo mancante viene segnalato dopo 90 minuti di tolleranza, considerando fuso italiano, notte e fine settimana. Gli orari GitHub possono subire ritardi e i workflow di repository pubblici inattivi possono essere disabilitati dal servizio; un monitoraggio esterno immediato non è implementato.

## Verifiche

`npm test`: 43 test per deduplicazione, revisioni, preferenze, date italiane, retry, esclusioni, credenziali non esposte, salvataggi concorrenti, quota e versionamento documenti; test DOM per navigazione, filtri, schede, follow e importazione; regressioni cloud sync esistenti.

Dashboard desktop e scheda gara responsive 402×874 verificate in Safari su una demo isolata. I dati della demo non sono stati salvati nel database. I test locali e la verifica visiva non sostituiscono le prove reali delle fonti, riportate separatamente.

La diagnostica facoltativa può essere restituita come archivio cifrato AES-256-GCM con chiave protetta tramite RSA-OAEP-SHA256. La chiave privata temporanea rimane sul computer di verifica; al runner si fornisce soltanto la chiave pubblica. L’artefatto cifrato scade dopo un giorno. Valori degli input e credenziali non vengono letti nei diagnostici e il testo resta sanificato anche prima della cifratura. La funzione è disattivata nelle esecuzioni ordinarie.

Le importazioni mantengono distinte procedure con riferimenti diversi anche se condividono la pagina di accesso; un URL comune non basta ad accorparle. La normale navigazione del portale conserva in memoria i parametri CSRF generati dal sito; i link persistiti vengono sanificati. Le difese CSRF restano attive.
