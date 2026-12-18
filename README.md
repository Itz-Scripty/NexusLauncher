# Nexus Launcher

A beautiful alternative launcher for **Regaliant**, the unofficial PC port of *Demon's Souls* (PS5) for Windows.

It does what the bundled launcher does - checks your game folder, remembers it for the port, starts the game - but in a proper dark-fantasy UI, and it adds a few things the original never had: save backups and restores, a session log browser, shader status, and quick display settings.

## Features

- Game folder check (title id, version, executable, modules, data folders) and remember it for the port
- Big Play button with safe mode, running timer and clean exit reports
- Pre-load shaders: drives the port's own preparation steps with live progress and a polite stop
- Install DLSS: NVIDIA's file from the DLSS SDK, verified by size and SHA-256
- Display settings (window mode, render scale, frame rate limit)
- Saves: browse, back up, restore, import
- Logs: every session with its errors, expandable

## Run

```
npm install
npm start
```

## What it writes

Nexus talks to the port through the same files its own launcher uses:

- `%APPDATA%\Regaliant\game.txt` - the chosen game folder
- `%APPDATA%\Regaliant\pcsettings.txt` - window mode, render scale, frame rate limit
- `%APPDATA%\Regaliant\display.txt` - fullscreen monitor / resolution / refresh rate
- `%APPDATA%\Regaliant\launch.txt` - safe mode for the next start

The game itself is started as `regaliant.exe` from the port folder, with the same
`DSPORT_CACHE` folder the original launcher would hand it.

## Not affiliated

Nexus is a community launcher, not part of Regaliant. Regaliant is GPL-3.0 software by
SulphurS16. Demon's Souls is a trademark of Sony Interactive Entertainment. You need your
own copy of the game.

## License

GPL-3.0. The game-folder check follows the logic of Regaliant's own launcher (GPL-3.0).
The Nexus emblem and all UI art are original.
