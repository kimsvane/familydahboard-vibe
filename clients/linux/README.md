# Family Dashboard Kiosk

Kiosk-appen er en dedikeret Linux-klient til en touch-enhed. Den kører ikke kalendere eller database selv. Den starter automatisk efter login, åbner Family Dashboard i fuldskærm og logger ind med adgangskoden på dashboardets egen login-skærm.

Pakkerne findes som `.deb` og `.rpm` til `x64` og `arm64`. Dermed dækkes blandt andet Surface Pro 4, Fedora, Debian, Ubuntu, Raspberry Pi 5 og andre 64-bit ARM-enheder.

## Første gang

1. Installer pakken på den enhed, der skal vise dashboardet.
2. Start appen fra programmen, eller log ind på enheden.
3. Indtast TrueNAS-adressen, for eksempel `http://truenas:8080`.
4. Tryk **Forbind**.
5. Indtast dashboardets adgangskode på den viste login-skærm.

Serveradressen gemmes lokalt i `~/.config/family-dashboard-kiosk/client.json`. Der gemmes ingen adgangskode på enheden.

## Hent pakkerne

Færdigbyggede pakker ligger som filer under **Releases** i repoet:
https://github.com/kimsvane/familydahboard-vibe/releases/latest

Her kan du downloade `.rpm` og `.deb` direkte i browseren uden zip eller GitHub-login.

## Installér

### Fedora, RHEL, Rocky Linux og andre RPM-systemer

```sh
sudo dnf install ./family-dashboard-kiosk-0.1.0-x86_64.rpm
```

På ARM skal du bruge `family-dashboard-kiosk-0.1.0-aarch64.rpm`.

### Debian, Ubuntu, Mint og lignende

```sh
sudo apt install ./family-dashboard-kiosk-0.1.0-amd64.deb
```

På ARM skal du bruge `family-dashboard-kiosk-0.1.0-arm64.deb`.

Pakkerne bygges automatisk uden signering, og pakkehåndtering kan derfor vise en advarsel om manglende udgiver-signatur.

## Start automatisk ved boot

Pakken installerer en XDG-autostart-post, så appen starter automatisk, når den dedikerede bruger logger ind på det grafiske skrivebord.

For at skærmen skal vise dashboardet direkte efter en strømcyklus skal den dedikerede bruger desuden have automatisk login aktiveret:

- **Fedora/GNOME:** Åbn *Indstillinger → Brugere → Automatisk login* for den dedikerede bruger.
- **Debian/Ubuntu:** Sæt `AutomaticLoginEnable=true` og `AutomaticLogin=<brugernavn>` i `/etc/gdm3/custom.conf`, og genstart GDM.
- **Raspberry Pi OS:** Brug indstillingen for automatisk login i Raspberry Pi OS. Kiosk-appen kræver Raspberry Pi OS Desktop eller en anden Linux med et grafisk skrivebord; Raspberry Pi OS Lite understøttes ikke af denne Electron-pakke.

## Betjening

- Tryk på tandhjulet i nederste højre hjørne for at åbne **Indstillinger**.
- Der kan ændres serveradresse, genindlæses dashboardet eller lukkes appen.
- Under **Vægskærm** styres skærmen: tidsplan, dvale, lysstyrke, sikker tilstand, tilstedeværelse (MQTT) og bundstribens opførsel.
- Hvis serveren ikke svarer, prøver appen automatisk hvert 15. sekund og viser en stor **Prøv igen**-knap.
- Skærmen holdes vågen af appen og `systemd-inhibit`, så den ikke går i pause under visningen.
- Berøring, rulning og tastatur fungerer normalt, fordi dashboardet vises i Chromium.

## Skærmstyring (displayctl)

Kiosken er den eneste, der bestemmer lysstyrke og slukning. Den skriver sine ønsker til `~/.config/displayctl/overrides.json`, og `displayctl.service` (systemd-bruger-tjeneste) fører dem ud i livet via KDE's D-Bus og `kscreen-doctor`. Der er dermed kun ét sted, der rører panelet – tidligere skrev både Electron og displayctl til skærmen.

- Tidsplan, dvale, dvalegrænse, sikker tilstand og minimumslysstyrke styres i indstillingerne.
- Skærmen vækkes ved berøring, af kamerabroen i dashboardet og af en MQTT-bevægelsessensor, hvis den er valgt.
- `displayctl status` viser den aktuelle tilstand; `displayctl wake` og `displayctl blank` kan bruges fra en terminal.
- Kilden følger med kiosk-pakken, og launchereren installerer den per bruger ved første start. Der kræves hverken root eller netværk.
- Slås skærmen ikke som forventet, er årsagen oftest, at `displayctl.service` ikke kører: `systemctl --user status displayctl`.

## Sluk unødvendige tjenester (kiosk-trim)

På en dedikeret kiosk-enhed er store dele af skrivebordet overflødigt. Scriptet `packaging/linux/kiosk-trim.sh` slår de tjenester fra, som kiosken ikke bruger: Plasma-panel og -skrivebord, Akonadi/MySQL, filindeksering, opdaterings- og programnotifikationer, KDE Connect, fjernskrivebord, crash-rapportering, printer-, modem- og iSCSI-understøttelse, Bluetooth, stemmeassistenten samt periodiske baggrundsjob.

Kiosken, KWin (compositor og `org.freedesktop.ScreenSaver`), PowerDevil (`org.kde.ScreenBrightness`), PipeWire, netværk og `displayctl` kører uændret.

```sh
sudo ./packaging/linux/kiosk-trim.sh --status   # vis hvad der stadig kører
sudo ./packaging/linux/kiosk-trim.sh --apply    # slå fra og stop nu
sudo ./packaging/linux/kiosk-trim.sh --revert   # fortryd
```

På den installerede kiosk-maskine ligger scriptet også som `/usr/local/sbin/kiosk-trim.sh`, så det kan køres uden at have repoet ved hånden.

`--apply` virker med det samme for de fleste tjenester; et genstart bekræfter, at de heller ikke starter ved boot. Scriptet er idempotent og kan køres igen efter en systemopdatering.

## Lavt CPU-forbrug (reduced motion)

Dashboardets ticker nederst på forsiden er en uendelig CSS-animation. På Surface Pro 4 holdt den KWin og Electron/GUI-processen i gang med at tegne nye frames hele døgnet – målt til ca. 18 % (KWin) og ca. 25 % (GPU-processen) af én kerne.

Kiosken starter derfor Chromium med `--force-prefers-reduced-motion`, som `web/styles.css` allerede respekterer: animationen står stille, og compositor/GPU går i tomgang. Flaget sættes både i `src/main.js` og i autostart-posten, så det også gælder efter en geninstallation.

Bundstriben kan stadig bruges. Under **Vægskærm → Bundstribe** vælges:

- **Skift mellem beskeder** (standard) – én besked ad gangen, skifter hvert 8. sekund uden animation. Lav CPU.
- **Rullende ticker** – den oprindelige animation. Kiosken lægger selv CSS ind i dashboard-siden, så det virker uden at ændre serveren. Bruger mere CPU og giver mere varme.

Målt på maskinen faldt det samlede CPU-forbrug fra ca. 49 % til ca. 12 % (to kerner), KWin fra ca. 18 % til 0 % og GPU-processen fra ca. 25 % til 0 %. Dashboardet og dets data er uændret.

## Opdatér

Byg en ny pakke og installér den over den eksisterende:

```sh
sudo dnf install ./family-dashboard-kiosk-0.1.0-x86_64.rpm
```

Serverens kalendere og øvrige data ligger kun på TrueNAS. En opdatering eller geninstallation af kiosk-appen sletter dem ikke.

## Nulstil opsætningen

```sh
rm -f ~/.config/family-dashboard-kiosk/client.json
```

Start appen igen, og indtast serveradressen.

## Udvikling

```sh
npm ci
npm run check
npm test
npm start
```

Byg Linux-pakker på en Linux-maskine eller i CI:

```sh
npm run dist
```
