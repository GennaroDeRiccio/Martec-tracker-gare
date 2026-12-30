# Attivazione monitor — 28 dicembre 2026

## Stato verificato

- Il progetto effettivo è `womgimfjiwkzyewtfiup`, Martec-Tracker-Gare, organizzazione Martec s.r.l., piano Free.
- Il connettore Supabase della chat continua a vedere un altro account. È stata trovata una via operativa tramite **CUA nativo Safari**: `cua.getApp("Safari")`. Il browser connector non è disponibile; l’app Codex non è controllabile. Non ripetere istruzioni di riconnessione all’utente: Safari ha già consentito di procedere.
- SQL Editor: creati `public.monitor_data` e bucket privato `monitor-documents`. Verifiche in lettura riuscite: RLS true, anon SELECT negato, authenticated SELECT consentito e INSERT/UPDATE/DELETE negati, bucket private true, limite file 10485760, nessun’altra policy su storage.objects.
- Inventario cloud: 24 portali; solo nomi, URL e presenza credenziali letti. Inventario locale riservato in `.local-backups/monitor-portals-inventory-20261228.json`, escluso da Git. Nessun valore username/password estratto.
- Un URL di portale era un link di recupero temporaneo: non riutilizzare query string/token. `portalUrl()` elimina query/hash e normalizza recover.wp al login per i metadati del monitor.

## Pubblicazione

Repository: https://github.com/GennaroDeRiccio/Martec-tracker-gare

Sito: https://gennarodericcio.github.io/Martec-tracker-gare/

- Commit iniziale attivazione `bf3e3620a8c430b535246076b21c5214c91f4727`: dashboard e scanner isolato, 17 test, workflow. Pages build riuscita; HTML online verificato con i nuovi script.
- Commit `71724c1e875817bfdd010b25e85c1e57541c00e3`: adattatore Portale Appalti/UBUY su otto istanze, verifica migliorata del login FareAppalti, esclusione dei tre portali DigitalPA che indicano identità digitale per utenze italiane. 18 test passati prima della pubblicazione.
- La cartella iniziale non è un repository Git. Clone di confronto in `/tmp/martec-monitor-activation` (contiene un commit locale equivalente al primo, con SHA diversa). `git push` fallisce per DNS nell’ambiente; pubblicazione effettuata con API Git Data di GitHub (`gh api`, tree + commit + aggiornamento ref senza force), senza sovrascrivere cambiamenti remoti concorrenti.
- Il workflow era `disabled_inactivity`; riattivato solo dopo la pubblicazione del nuovo scanner. Orari 9, 13, 17 Europe/Rome. Attenzione: GitHub può nuovamente disattivare workflow di repository pubblici inattivi; l’interfaccia segnala controlli mancanti dopo 90 minuti di tolleranza.

## Prove reali

Prima esecuzione: https://github.com/GennaroDeRiccio/Martec-tracker-gare/actions/runs/52310406255

- Limite di prova: due pagine per portale.
- CNR: 15 procedure raccolte e salvate, stato partial.
- FareAppalti: stato error, codice credentials. La prima versione giudicava il login dalla presenza del campo password; nel commit successivo la verifica è stata migliorata per attendere l’esito e distinguere un rifiuto esplicito da un modulo non completato.
- Gli altri portali erano pending, MePA escluso.
- Il job conclude failure perché esiste un errore/copertura parziale; il salvataggio dei dati è comunque riuscito.

Seconda esecuzione: https://github.com/GennaroDeRiccio/Martec-tracker-gare/actions/runs/52314671294

Interrotta dopo aver rilevato timeout ripetuti. Il commit successivo ha introdotto il limite di due minuti per portale e il salvataggio dopo ogni fonte.

Terza esecuzione: https://github.com/GennaroDeRiccio/Martec-tracker-gare/actions/runs/52317017809

Interrotta dopo il salvataggio della ricognizione e dopo aver individuato sulle pagine reali un blocco CAPTCHA non ancora riconosciuto. Le prime fonti sono state salvate correttamente grazie ai checkpoint.

Quarta esecuzione mirata `52318682295`: annullata prima della raccolta, sostituita dalla configurazione che esclude i portali interattivi verificati.

Quinta esecuzione: https://github.com/GennaroDeRiccio/Martec-tracker-gare/actions/runs/52318958064

Avviata sul commit `be22fec104754a25f2bafd494ea127e2721d9a9a`, limite due pagine. Ultimo checkpoint verificato: ATAC excluded e CNR partial, 15 procedure. Verificare esito FareAppalti e START prima di dichiarare gli accessi funzionanti.

## Pubblicazioni successive

- `31a211996592c8fc24f441e6e6a29c7ca785a29d`: checkpoint per portale, limite temporale, ricognizione anonima, aggiornamento frontend per versione. 20 test.
- `c7d12df4181221433e939c2e1df4939f634e7ae9`: adattatore START sulla pagina reale `/index/index`, conservazione dell’ora nelle scadenze, timeout espliciti e diagnostica limitata al numero di riga sorgente. 21 test.
- `be22fec104754a25f2bafd494ea127e2721d9a9a`: riconoscimento CAPTCHA visibile prima dell’inserimento credenziali; esclusione delle otto istanze Portale Appalti/UBUY verificate. 22 test e regressioni cloud sync passati.

## Copertura verificata

- CNR: raccolta effettiva di 15 procedure; recupero ancora parziale per il limite di prova. Non confondere gli atti pubblicati con gare ancora aperte.
- FareAppalti e START: adattatori pubblicati, prove di accesso in corso. Non dichiararli operativi prima dell’esito.
- Gestione manuale: MePA, Città della Scienza, IIT, C.U.C.; inoltre ATAC, ENEA, UniSannio, Ferrara, Trieste, Salerno, Sapienza, Vanvitelli. Tutte le otto pagine Portale Appalti/UBUY mostrano `.frc-captcha` nel dialogo iniziale. Diverse dichiarano anche identità digitale obbligatoria. Nessuna verifica anti-bot è stata risolta o aggirata.
- Da integrare: AQP, ASI, EAV, EmPULIA, Governatorato, Italo, NTT DATA, ST, SINTEL. La ricognizione anonima non conta come raccolta gare.
- ASI verificato anche tramite Safari: elenco pubblico Net4market con sette procedure, pulsante a lente per la scheda, link diretto copiabile e allegati. È ancora da implementare il relativo adattatore; nessun login manuale effettuato.

## Verifica visiva

Dashboard desktop e scheda CNR controllate in Safari sulla demo locale; modalità responsive 402×874 leggibile, poi ripristinata. I dati della demo non sono stati salvati nel database. L’interfaccia rimane provvisoria: redesign generale e mockup da approvare dopo le funzioni.

## Prossimi passi

1. Verificare esito della quinta esecuzione e leggere solo diagnostica sanificata; mai stampare ambienti, valori input o payload completo.
2. Completare gli adattatori rimanenti sulle strutture reali; non considerare il pulsante SPID opzionale un obbligo.
3. Per EmPULIA la pagina pubblica mostra anche IDAZIENDA oltre a username e password: verificare quali dati sono effettivamente richiesti prima di chiedere informazioni all’utente.
4. Rendicontare copertura e impedimenti portale per portale; evitare affermazioni di integrazione completa delle 24 fonti.

## Ripresa del 29 dicembre

La prova mirata `52320173164` sul commit `cf0a8229b054427e5efcf5b77aad7f9ac9f86c79` ha raccolto 16 risultati FareAppalti. La successiva esecuzione programmata `52416975781` ha raccolto 176 risultati CNR e 167 FareAppalti, salvati con copertura parziale. Si tratta dei conteggi restituiti dagli adattatori, non di un totale unico deduplicato del database. START ha ancora restituito timeout nella navigazione iniziale, prima di autenticarsi.

Il collegamento FareAppalti usa ora la banca dati sulla stessa origine (`/banca-dati/ricerca/`), riconosce le schede correnti `data-slot=tender`, mantiene i link reali e scorre l’elenco virtuale. L’accesso è quindi verificato; documenti e copertura completa rimangono parziali.

È stato preparato un adattatore START tramite richieste HTTP e il modulo tradizionale reale. Mantiene i cookie nella sessione server, limita i redirect allo stesso host, non reinvia POST con credenziali sui redirect e si ferma sulle conferme interattive. Le schede che richiedono JavaScript restano esplicitamente parziali, senza inventare scadenze o URL di allegati. Prova reale ancora da eseguire. Test locali: 25 passati, oltre alle regressioni cloud sync.


Il commit `44b06d96878bf530404245a4b0540b83c30d3bbb` ha pubblicato START HTTP. Prova `52478016501`, job `162345421547`: timeout anche nella richiesta HTTP iniziale (3 tentativi, nessun accesso effettuato). Pages build verificata sul commit. Non classificare questo esito come password errata; dal server il sito non risponde nel limite disponibile.

Il 29 dicembre l’utente ha confermato che il codice ditta EmPULIA è già salvato. SQL in sola lettura ha verificato che il record contiene il codice nelle note in formato riconoscibile; nessun valore di codice/utente/password è stato letto o stampato. Il planner ora lo legge server-side dalle note, oltre a supportare campi espliciti. Sono in preparazione adattatori distinti per Net4market (ASI/EAV) ed EmPULIA. Il primo dichiara sempre copertura parziale della prima pagina e distingue apertura da pubblicazione. EmPULIA richiede un segnale positivo di autenticazione e mantiene parziali liste e documenti non verificati. Non dichiarare questi collegamenti operativi prima della prova reale.


Il commit `e15cd37f64ea8fff24065e6af477371cc643dec1` ha pubblicato Net4market ed EmPULIA. Prova `52479280505`, job `162349565255`: ASI timeout nella selezione dell’elenco dopo login (riga 31); EAV accesso non confermato (layout, riga 29); EmPULIA marker di autenticazione non trovato nella pagina principale (layout, riga 45). Nessuna di queste fonti è ancora dichiarata operativa.

Correzioni successive: selezione esplicita BANDI DI GARA su Net4market; lettura dei frame EmPULIA e verifica positiva dell’uscita/logout; diagnostica limitata a tipi/nomi input, numero tabelle/moduli ed etichette di navigazione predefinite, mai valori digitati. Gli errori di layout non vengono ritentati automaticamente: non sono errori temporanei.

La configurazione ora comprende esplicitamente tutte le 24 fonti: 12 manuali, 8 con adattatore (compresi NTT DATA e ST ancora da verificare), 4 in ricognizione (AQP, Governatorato, Italo, SINTEL). AQP dispone di una pagina fornitore distinta dal vecchio indirizzo albo; Governatorato ha una URL HTTPS disponibile. Italo restituisce 503 anche nella prova pubblica. SINTEL rimanda a IdPC tramite SAML; non è ancora stato validato il metodo di accesso per l’utenza. La ricognizione anonima si aggiorna una volta al giorno sulla pagina corretta. Test locali: 30 passati e regressioni cloud sync.


Il commit `a16199a20a9942041acd5bcb7996d71292e8cd72` ha introdotto diagnostica sanificata e lettori riservati NTT/ST. Prova `52480268316`, job `162352832271`: ASI timeout nella lettura elenco; EAV layout con tre campi password visibili; EmPULIA layout dopo invio login; NTT layout con sei campi `codeFirst`…`codeSixth` (conferma interattiva); ST modulo login ancora presente. I dettagli non contengono valori digitati.

Verifica Safari del 29 dicembre: SINTEL consente di scegliere Nome utente e password sul provider IdPC (`idpcwrapper.crs.lombardia.it` → `idpcrlmain.crs.lombardia.it`), pertanto non va escluso per il solo pulsante SPID. AQP ha un modulo fornitore con input `login` e `password`. Governatorato, dopo il caricamento completo del login, mostra un reCAPTCHA visibile: gestione manuale. NTT richiede un codice a sei cifre: gestione manuale. Nessuna conferma risolta e nessuna password modificata.

Una query aggregata in sola lettura ha verificato **342 risultati salvati**, payload monitor circa **106 kB**. Non confondere questo totale con gare pubblicate oggi o con sole gare aperte.

Modifiche successive: aggiunto flusso tradizionale SINTEL sui tre host effettivamente verificati, modulo AQP corrente, esclusione NTT/Governatorato, rilevamento dei sei campi codice e delle richieste di cambio password, diagnostica con soli indicatori fissi di rifiuto accesso/cambio password e intestazioni griglia. Net4market supporta anche griglie con intestazioni esplicite; date di apertura e pubblicazione rimangono distinte. 32 test locali e regressioni cloud sync passati prima della pubblicazione.


Il commit `f845da87ea39ac79548c78daa47500bb3fdfabb9` ha pubblicato SINTEL/AQP e le esclusioni NTT/Governatorato. Prova `52481578339`, job `162357204072`: AQP area riservata raggiunta, zero gare lette e stato partial; ASI timeout nella griglia (riga 48); EAV excluded per richiesta cambio credenziali; EmPULIA layout (riga 48); ST layout; SINTEL timeout prima del login (riga 7). NTT/Governatorato esclusi senza nuovi tentativi.

La query sui diagnostici conferma che AQP non espone ancora intestazioni/link gare riconosciuti; ASI mostra 22 tabelle e quattro filtri ma nessuna intestazione della griglia finora riconosciuta. Su ST il modulo iniziale è ancora presente; non è stato verificato un rifiuto esplicito delle credenziali, perciò non chiedere all’utente di sostituirle sulla sola base del layout. EmPULIA potrebbe aprire una nuova finestra: aggiunto supporto alla pagina attiva del contesto e conteggio pagine per verificarlo.

Diagnostica opzionale del workflow (`debug`, default false): solo testo visibile limitato e rimosse tutte le credenziali note, URL e bearer; conservazione nel monitor privato, mai nei log GitHub o nell’interfaccia di prodotto. Serve per individuare i lettori delle pagine effettive evitando altre ipotesi sul markup. Test locali 34 e regressioni cloud sync passati. I messaggi amministrativi privi di CIG o riferimento gara non vengono importati come gare.


Il commit `3e37a02c95b02db28b3b7e119c7c6878d8b7f93a` ha pubblicato popup e diagnostica opzionale. Prova `52483073407` (job `162362254962`): ASI timeout nella pagina privata, EmPULIA layout, ST layout. Il commit `e96a0e981a1337a5d2f9dcf5904d91372596f22b` estende la diagnostica alle raccolte parziali; prova AQP `52483274716` (job `162363587047`), accesso riuscito e lettura ancora zero/partial.

La diagnostica sanificata ha chiarito la struttura effettiva: ASI apre il dashboard accreditato con menu E-procurement; AQP apre il cruscotto con RdO, RdI e Avvisi in Area Pubblica; EmPULIA si autentica ma apre Lista Attività con 8 comunicazioni e istruzioni di Accettazione / Presa Visione prima dell’accesso. L’utente ha confermato che ST/Sicureasy serve soltanto per documenti e qualifiche: escluso dal monitor gare, mantenuto nel gestionale Portali. Nessun avviso EmPULIA è stato accettato automaticamente.

Modifiche successive: EmPULIA passa alla gestione manuale per la presa visione; ST escluso per destinazione funzionale; motivi manuali distinti e conservati negli esiti. ASI legge prima l’elenco pubblico, apre le schede in sola lettura e prova a recuperare il link diretto originale; poi apre E-procurement per l’area riservata. AQP apre i menu reali RdO/RdI/Avvisi in Area Pubblica; riconosce le tabelle con codice e titolo, senza trasformare messaggi generici in gare. 36 test locali e regressioni cloud sync passati prima della pubblicazione.


Il commit `09bd24952f1e6d7a0b7d824ed52238e8de9161e3` ha pubblicato i menu AQP e le schede pubbliche ASI. Prova `52485029573`, job `162368769410`: AQP partial/0, ASI partial/6, EAV/EmPULIA/ST esclusi senza nuovi login. Prova separata SINTEL `52485215990`, job `162369626357`: ancora timeout nella scelta Nome utente e password, prima della compilazione delle credenziali.

Verifica reale della UI autenticata in Safari: dashboard Monitor Gare, filtri per giorno, pagina ASI con sei procedure, titoli completi, scadenze con ora e link diretto originale (`customEntryView`/`idProcedura`) funzionanti. Il pannello mostrava 405 opportunità compreso lo storico precedente; questo numero è distinto dal solo archivio automatico. Date originali FareAppalti verificate a campione via query: formato gg/mm/aaaa correttamente normalizzato, nessuna data inventata quando assente.

L’utente ha poi iniziato a usare Safari per altro lavoro e il controllo gli è stato lasciato. Ha autorizzato esplicitamente la ripresa della scheda Supabase per la verifica AQP; il servizio CUA ha però restituito errore ScreenCaptureKit e timeout anche dopo ripristino della sessione. Non sono state chieste altre riconnessioni Supabase. L’ultima lettura diagnostica AQP/SINTEL resta pertanto incompleta.

Modifiche successive: CIG Net4market riconosciuto anche con colonne vuote iniziali; identificazione delle procedure protetta quando più gare condividono la stessa pagina iniziale, senza accorparle per il solo URL; preferenze follow conservate quando compare un CIG e le fonti vengono accorpate. SINTEL prova a chiudere il banner tecnico dei cookie e riconosce anche le etichette inglesi di accesso tradizionale. 38 test locali e regressioni cloud sync passati prima della pubblicazione. Previsto un controllo completo fresco dopo la pubblicazione, senza nuove richieste di password all’utente.


## Ripresa del 30 dicembre

Commit `4a66ca2c6cdefd55fa3f750a1b6472be9c431b61`: prova completa `52487665128` (job `162377635982`) e programmata `52561239427` (job `162628736046`). La programmata è iniziata il 29 dicembre alle 16:14 UTC, cioè 17:14 Europe/Rome. CNR ha restituito rispettivamente 203 e 164 risultati; ASI sei in entrambe; AQP zero/parziale; FareAppalti errore layout alla riga 225 dopo login, senza messaggio di credenziali errate riconosciuto; SINTEL timeout alla scelta tradizionale, START timeout HTTP iniziale. Diciassette fonti manuali saltate senza nuovi accessi. Gli esiti parziali producono exit 1 ma i checkpoint precedenti sono stati salvati; non interpretarli come perdita di tutti i dati.

Safari continua a non essere disponibile al controllo automatico (avvio pipe nativa fallito). Per proseguire senza riconnessioni ripetute, il commit `6b01d73b6420079170525582edae73c8c0c24e7b` introduce un ritorno diagnostico facoltativo cifrato: AES-256-GCM, chiave avvolta con RSA-OAEP-SHA256, chiave RSA almeno 3072 bit. La chiave privata temporanea resta locale con permessi 0600; al runner solo quella pubblica. Il file caricato come artefatto contiene soltanto la busta cifrata e scade dopo un giorno; nessun testo riservato in log pubblici. Lo scanner continua a sanificare la diagnostica prima della cifratura. Non si esporta app_state né l’archivio gare completo. Prova di andata e ritorno e controllo di assenza del testo in chiaro aggiunti: 39 test e regressioni cloud sync passati.

Avviata prova mirata `52709873479` su FareAppalti, AQP, SINTEL e START, limite due pagine. Attendere l’esito e leggere il diagnostico locale prima di correggere i flussi o attribuire i problemi alle credenziali.


La prova `52709873479` (job `163129209235`) è completata: AQP partial/0, FareAppalti layout/0, SINTEL timeout/0, START timeout/0; i checkpoint sono stati salvati. Busta cifrata recuperata e decifrata soltanto localmente. La schermata AQP mostra realmente «Mie RDO», «RDO per tutti» e «Nessuna RdO da mostrare»: lo zero riguarda la prima vista, non prova l’assenza di avvisi pubblici. SINTEL mostra la scelta «Nome utente e password», ma il selettore precedente richiedeva erroneamente il ruolo link. FareAppalti resta nel modulo senza un errore esplicito; non c’è evidenza sufficiente per chiedere nuove password. START non ha ancora raggiunto la pagina prima del timeout.

Correzioni: SINTEL seleziona il testo effettivo visibile senza imporre un ruolo HTML; AQP evita corrispondenze nascoste nei menu e apre anche la vista RDO per tutti. Diagnostica facoltativa estesa ai soli host/percorso senza query, metodo/stato HTTP e codici di trasporto; mai body di login, header di autorizzazione, cookie o valori input. Per ogni vista AQP il testo sanificato rimane privato e cifrato nell’eventuale esportazione. 39 test e regressioni cloud sync passati prima della nuova prova.


Il commit `fd76761de7589aa88a5b1c7e862141b1695f9cf4`, prova `52711061491` (job `163133127700`), ha raccolto sette AQP dalla vista RDO per tutti e nuovamente 16 FareAppalti; SINTEL ancora timeout prima del login. Il diagnostico AQP conferma sette righe e il campo distinto «Tempo limite per esprimere interesse». La vista Mie RDO è effettivamente vuota. Nessuna comunicazione generica viene trasformata in una gara.

Il codice pubblico corrente FareAppalti verifica il servizio `api2.fareappalti.it/auth/signin`, JSON email/password, memorizzazione accessToken sull’origine app. Il commit `092a6267c2279d8383685ed1642c056f2cc6dff8` ha preparato questo flusso ordinario senza redirect di POST; prova `52711539099` inizialmente classificata network per risposta diversa da 200. La correzione accetta tutti gli stati HTTP 2xx, come il client ufficiale, senza registrare token/cookie/body di login. Origine pagina e endpoint sono vincolati esattamente; 401 non installa sessioni né viene ritentato. Test dedicato con risposta 201 e destinazione non autorizzata.

Il commit `78f4a7ad5a0c181cf89c880a38009d5d3a988a50`, prova `52712023044` (job `163136383555`): sette AQP, 16 FareAppalti e accesso SINTEL riuscito senza OTP. La selezione SINTEL tollera le spaziature e apre gli altri metodi quando necessario. La pagina riservata segnala «il modulo di iscrizione è scaduto»; nessun rinnovo effettuato. La lettura raggiunge Comunicazioni generali (non comunicazioni ufficiali di gara), senza inventare procedure.

La ricognizione AQP ha evidenziato che navigare verso link precedentemente sanificati rimuoveva anche il normale parametro CSRF e provocava un rifiuto del sito. La correzione conserva in memoria l’URL originale generato dal portale per le navigazioni autorizzate e persiste solo la versione sanificata; non disabilita o aggira la protezione. Le nuove viste e la sezione SINTEL Procedure restano da verificare nella prova successiva.

Il commit `6f05c4c183000d79347fa88a3deb13710809cdc6` pubblica questa correzione, l’avviso SINTEL nel messaggio del controllo, la distinzione tra termine interesse e offerte, promemoria dedicati e importazioni separate per procedure con riferimenti diversi ma URL comune. Test DOM verificano importazione ripetuta di due riferimenti, note con termine interesse e nessuna scadenza offerte inventata. 41 test e regressioni cloud sync passati.


Il controllo `52712692820` (commit `6f05c4c183000d79347fa88a3deb13710809cdc6`) ha confermato sette AQP e l’accesso SINTEL con avviso di iscrizione scaduta. SINTEL apre Procedure e il modulo di ricerca; non sono ancora state raccolte procedure. Le normali comunicazioni generali non sono trattate come gare. Il successivo `52713415411` (commit `0e0a747c8e8541b0ff113993d496a17af4400562`) ha verificato i sette link diretti AQP con `rfqId` e il termine interesse 20/01/2027 12:00, conservato senza inventare una scadenza offerte. Documenti non ancora recuperati. Il controllo `52714005133` ha ulteriormente verificato i controlli reali delle pagine: alcuni menu AQP restano fuori dall’area visibile e il modulo ricerca SINTEL usa input di invio, non link testuali.

La prova `52714479263` è stata annullata durante l’installazione delle dipendenze del browser (scanner non ancora avviato). Il log conferma il blocco nella fase apt, su runner ubuntu-latest 26.04, senza accessi ai portali o scritture monitor. Commit `caac8d3aa3ed0202e5a5f4e3b5cc0c25b9ffb7bf`: installazione del browser con prova di avvio; pacchetti di sistema aggiuntivi solo se necessari, nuova prova di avvio e limite di otto minuti per l’intera fase. Il nuovo controllo `52715336419` ha superato la preparazione e ha effettivamente avviato lo scanner.


La prova `52715336419` ha verificato la scheda originale della RdO AQP: CIG in tabella attributi, valore, descrizione integrale, campo Chiusura - Data e termine Invio/Risposta messaggi. Non è stato premuto Esprimi Interesse. Il lettore ora apre le schede in sola lettura, conserva questi campi distinti e torna all’elenco. Allegati con URL di sessione non vengono ricostruiti rimuovendo i token. I menu AQP principali espandono sottomenu: aggiunte le destinazioni effettive Elenco RDI, RDI per tutti e Avvisi in Area Pubblica Correnti/Passati. La ricerca SINTEL usa il pulsante effettivo Trova. Lettore tabelle SINTEL conservativo: richiede Nome/Id/Stato, distingue apertura da pubblicazione e rifiuta la tabella delle comunicazioni generali. 43 test e regressioni cloud sync passati prima della prova completa.
