# Nexus Launcher

A beautiful alternative launcher for **Regaliant**, the unofficial PC port of *Demon's Souls* (PS5) for Windows.

It does what the bundled launcher does - checks your game folder, remembers it for the port, starts the game - but in a proper dark-fantasy UI, and it adds a few things the original never had: save backups and restores, a session log browser, shader status, and quick display settings.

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
