# Quizéeum

**Quizéeum** ist eine minimalistische Web-App, die das Erkennen und Einordnen von Kunstwerken spielerisch vermittelt. In fünf Runden kann das Fertigstellungsjahr geschätzt oder der Künstler per Multiple Choice erkannt werden. Casual spielt sich ohne Zeitdruck; im Wettkampfmodus gibt es 10 Sekunden pro Frage und einen Zeitbonus. Ergebnisse und persönliche Bestwerte werden lokal im Browser gespeichert; Gemälde und Skulpturen werden über die Met Collection API geladen und mit Bild, Titel, Künstler und Fertigstellungsjahr in der IndexedDB des Browsers zwischengespeichert.

---

## Projekt starten (How to Run)

Das Projekt basiert vollständig auf reinem **HTML, CSS und Vanilla JavaScript** (ohne externe Frameworks oder Libraries). Für die Gemälde wird eine Internetverbindung zur Met Collection API benötigt; Ergebnisse und Cache bleiben lokal im Browser.

1. Repository klonen oder ZIP herunterladen und entpacken.
2. Rechtsklick auf `index.html` → "Öffnen mit" → Browser auswählen (z. B. Chrome, Firefox, Edge).

Oder über Github Pages die [Live-Demo ansehen](https://bu-al.github.io/HCI.GroupProject.Group16/sites/index.html)
## Prototyp-Umfang

- Alle Seiten sind statisch und nutzen HTML, CSS sowie JavaScript.
- Es gibt folgende Quizarten: Jahreszahl-Schätzung und Künstler per Multiple Choice erraten.
- Der Spielverlauf und die Bestenliste sind nur auf dem jeweiligen Gerät verfügbar. Es gibt keine Konten oder Online-Funktionen.
- Die Startseite lädt Gemälde und Skulpturen im Hintergrund in die IndexedDB. Der Cache wird bei 100 Werken pausiert und bei weniger als 50 Werken wieder aufgefüllt.

Team-Mitglieder:
Alexander Bugar, 
David Truong,
Moritz Walter Gustav Wiedenroth,
Noah Kühne
