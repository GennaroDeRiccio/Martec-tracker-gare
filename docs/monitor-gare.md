# Monitor Gare — configurazione e verifica

## Decisioni confermate

Panoramica di tutti i portali automatici con notifiche e promemoria; pagina per portale; scheda per gara con ente, CIG/RdO, importo, scadenza, procedura, date, fonti e documenti. Raccogliere tutti i risultati e mettere in evidenza i settori Martec. Distinguere prima rilevazione, pubblicazione esplicita e variazioni. Accorpare lo stesso CIG mantenendo le provenienze.

Controlli alle 09:00, 13:00 e 17:00 Europe/Rome ogni giorno, con massimo due tentativi aggiuntivi su errori temporanei. Nessun costo aggiuntivo; nessun piano a pagamento attivato. Portali con SPID, OTP o conferme interattive esclusi e gestiti a mano. Notifiche solo nel gestionale. Copie documentali per gare da seguire. Il redesign generale è un lavoro futuro con mockup da approvare.

## Inventario iniziale del sorgente (prima della verifica cloud)

| Portale iniziale nel codice | Stato del nuovo collegamento |
| --- | --- |
| CNR | Adattatore per `www.urp.cnr.it/gare`; struttura verificata su HTML pubblico, esecuzione completa da verificare |
| FareAppalti | Adattatore con login, paginazione e documenti; accesso reale da verificare |
| MePA | Escluso: identità digitale, gestione manuale |
| START, SINTEL, EmPULIA | Da verificare per modalità di accesso; adattatori non implementati |
| UBUY | Da verificare l'istanza effettiva usata: il dominio generale non identifica l'ente |
| Portali Portale Appalti / UBUY | Adattatore con login, elenchi pubblici, rilevamento elenchi riservati, paginazione e documenti; prova reale in corso su otto istanze |
| EAV, Città della Scienza, Governatorato Città del Vaticano | URL assente nell'elenco iniziale; inventario cloud da verificare |
| Email | Non è un portale web; nessun collegamento alla posta configurato |

Questo è l'inventario iniziale del sorgente, non quello aggiornato nel database. L’accesso MCP resta collegato a un altro account. La sessione Safari dell’utente consente l’accesso al progetto corretto ed è stata usata per verificare schema e inventario reale: 24 portali. I valori delle credenziali non sono stati letti o stampati.

## Persistenza e accessi

- `app_state`: il gestionale conserva preferenze di follow/importazione tramite il salvataggio esistente. Lo scanner legge questo archivio e le credenziali dei portali, senza modificarlo.
- `monitor_data`: risultati automatici e ultimi controlli per workspace, cronologia limitata a 200 esiti. Lettura con RLS per membri attivi; scrittura solo server con service role.
- `monitor-documents`: bucket privato, percorsi separati per workspace/gara. La consultazione genera link firmati di 60 secondi; i link firmati non vengono conservati.
- Il workflow serializza le esecuzioni. Il salvataggio del monitor controlla la versione per evitare sovrascritture concorrenti.
- Lo schema di `supabase-monitor.sql` è stato applicato tramite SQL Editor della sessione Safari, dopo aver verificato l’assenza di tabella e bucket. Verifiche successive: RLS attiva, accesso anonimo negato, utenti autenticati in sola lettura del monitor, bucket privato, nessun’altra policy Storage. Il nuovo codice è stato pubblicato su GitHub e GitHub Pages; nessun dato operativo esistente è stato eliminato.

## Copertura e limiti operativi

CNR usa la pagina pubblica URP, distinta dall'area riservata `portalegare.cnr.it`. Sono presenti anche atti relativi ad affidamenti già disposti: non ogni pubblicazione è necessariamente un'opportunità ancora aperta. Non viene inventata una scadenza assente. La data di protocollo è distinta dalla data di pubblicazione.

La prima raccolta CNR ha un limite di pagine per contenere il lavoro. Se il limite viene raggiunto, il controllo resta parziale e il cursore viene ripreso nelle esecuzioni successive, ricontrollando prima le pagine iniziali. Dopo aver completato il recupero, il controllo incrementale si ferma dopo due pagine note. Le gare seguite vengono ricontrollate anche oltre le pagine iniziali. Un controllo programmato non completato diventa visibile dopo una tolleranza di 90 minuti rispetto all’orario atteso, con gestione del fuso italiano e della fascia notturna. Un monitoraggio esterno immediato del job non è implementato.

FareAppalti mantiene lo stato parziale se incontra il limite di paginazione o schede non leggibili. La struttura dell'area riservata richiede verifica reale. Eventuali collegamenti su domini esterni non approvati richiedono verifica; non si inseguono redirect di download usando sessioni autenticate.

Inviti e comunicazioni riservate non sono ancora raccolti da un adattatore dedicato. Il pannello supporta le informazioni ricevute, ma non offre una copertura dichiarata di quelle sezioni finché non vengono implementate e verificate.

Archivio: massimo 500 MiB per il monitor, 10 MiB per file, 30 tentativi per portale/esecuzione. Il budget viene misurato nel bucket; le altre quote del progetto, inclusi traffico e storage usato da altre funzioni, vanno verificate separatamente. Le copie vengono riverificate usando ETag o Last-Modified quando disponibili; un file sostituito allo stesso indirizzo produce una nuova copia e una voce nello storico. I controlli danno precedenza ai documenti mai controllati o verificati meno di recente, evitando che il limite per esecuzione blocchi sempre gli ultimi allegati. Nessuna cancellazione automatica. Documenti senza dimensione dichiarata o con formati inattesi restano come link originali.

## Verifiche

`npm test`: unit test per deduplicazione, revisioni, preferenze, date italiane, retry, esclusioni, salvataggi concorrenti e quota documenti; test DOM per navigazione, filtri, schede, follow, importazione senza duplicati, controllo ruolo, errori e stato da attivare; regressioni sulla sincronizzazione esistente.

La struttura della pagina CNR è stata controllata su HTML pubblico scaricato nella sessione. Il connettore browser e Chrome headless non erano disponibili; successivamente la verifica tramite Safari nativo è riuscita: dashboard desktop e scheda gara in modalità responsive 402×874 controllate su dati di prova. Le prove degli accessi reali vengono rendicontate separatamente e non sono sostituite dai test DOM.

## Criteri di attivazione

1. Accesso al progetto Supabase corretto e verifica delle quote gratuite complessive.
2. Applicazione dello schema e verifica delle policy di isolamento fra workspace.
3. Inventario aggiornato dei portali e conferma delle istanze reali.
4. Prova di ogni adattatore con accesso reale e controllo dei risultati a campione, incluse paginazione, rettifiche, inviti e allegati.
5. Prova dell'archiviazione e della consultazione autenticata, con limiti quota.
6. Verifica visiva desktop/mobile e pubblicazione dei file aggiornati.
7. Esecuzione manuale del workflow e verifica delle esecuzioni programmate, inclusi gli errori.


## Verifiche aggiuntive del 28 dicembre 2026

- L’accesso diretto al progetto configurato risponde “You do not have permission to perform this action”. L’utente sta ricevendo istruzioni per collegare l’account corretto. Nessun permesso è stato ampliato automaticamente.
- Il workflow remoto Monitor Gare risulta `disabled_inactivity`: deve essere riattivato dopo configurazione, pubblicazione e prova del nuovo scanner. Non è stato riattivato il vecchio scanner.
- Le URL iniziali `gare.unisannio.it` e `gare.atac.roma.it` non sono risultate risolvibili nella sessione. L’Università del Sannio pubblica un portale all’indirizzo ufficiale `https://e-procurement.unisannio.it/`. L’inventario cloud resta necessario per verificare l’istanza realmente usata dall’azienda.
- La pagina START corrente è un’applicazione JavaScript: non viene inventato un parser basato sul vecchio elenco HTML. L’area di accesso documenta credenziali tradizionali oltre all’identità digitale; la sola presenza di un pulsante SPID non deve escludere un portale che consente un accesso non interattivo.
- Documentazione di riferimento: [START accesso](https://start.toscana.it/identity/auth/login), [Università del Sannio](https://e-procurement.unisannio.it/), [gestione account collegati ChatGPT](https://help.openai.com/en/articles/20001494-connecting-and-managing-app-accounts-in-chatgpt).


## Aggiornamenti operativi

Il monitor è stato pubblicato su GitHub Pages; il workflow è stato riattivato. La prima esecuzione reale ha salvato 15 procedure CNR e segnalato un accesso non riuscito a FareAppalti. È in corso la verifica dell’adattatore Portale Appalti/UBUY su otto istanze reali.

Ogni portale dispone ora di un tempo massimo per controllo; i risultati disponibili vengono conservati con stato parziale quando la raccolta deve continuare. I risultati vengono salvati dopo ogni portale per non perdere il lavoro già completato. La risposta di salvataggio contiene solo la versione, non una seconda copia dell’intero archivio. Il frontend controlla prima la versione e scarica i risultati completi soltanto quando sono cambiati.

La ricognizione dei portali senza adattatore legge soltanto struttura del modulo e segnali di accesso interattivo, senza compilare credenziali e senza acquisire valori degli input. Non viene conteggiata come una raccolta gare riuscita.
