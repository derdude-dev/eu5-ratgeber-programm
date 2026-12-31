EU5 Ratgeber

Strategy advisor for Europa Universalis V. The program reads your campaign and writes
the recommendations into the “Advisor” panel in the game. It only works on your PC and
sends nothing to the internet.

SETUP

1. Subscribe to the mod EU5 Ratgeber in the Steam Workshop and enable it in the game
   under “Mods & DLCs” in your playset.
2. Before you unzip: right-click the zip file, Properties, tick “Unblock” at the bottom.
   Otherwise Windows asks every time you start it.
3. Put the folder in a permanent place, for example under Documents.
   The program runs from this folder.
4. Double-click “EU5 Ratgeber.exe”. On the first start it asks whether it should start
   with the game from now on, and it builds its game knowledge. That takes about half
   a minute.
5. Start the game, load or save a game. Then press “Refresh” in the panel.

WARNING FROM WINDOWS

The program is not signed. Windows or a virus scanner may therefore warn you.
With SmartScreen: “More info”, then “Run anyway”.
You can read the source code yourself:
https://github.com/derdude-dev/eu5-ratgeber-programm

NEW VERSION

1. Double-click “Ratgeber beenden.bat” (it stops the program).
2. Unzip the new zip file into the same folder and overwrite everything.

Mod and program must match. Otherwise the page shows a warning.

GOOD TO KNOW

- Panel and browser page are in German if the game runs in German, in every other game
  language they are in English.
- The mechanics wiki has additional notes that exist in German only.
- If you change the game language in the middle of a campaign, names from older saves
  stay in the old language.
- The map (at the top of the page) shows countries, control, markets and more. “Play”
  runs through the borders since the start of the game.
- “Open in PDX Tools” on the map opens pdx.tools, a site by other developers, and hands
  it your save in the browser. That only happens when you click it.
- After a game update the mod may need an update.
- The launch option -force_text_save is no longer needed since 0.35. Without it saves are
  much smaller. If the program cannot read your saves after a game update, it shows a
  warning. Then the option helps until the next version: in Steam right-click the game,
  Properties, Launch Options.
- The advisor ends with the browser tab, or with the game while the game is running.
  Should it ever hang: “Ratgeber beenden.bat”.
- Data and logs are in %LOCALAPPDATA%\EU5 Ratgeber\data.

TURN OFF AND REMOVE

1. Double-click “Ratgeber beenden.bat”.
2. Windows key + R, enter shell:startup, delete the shortcut “EU5 Ratgeber Waechter”
   there.
3. To remove it, delete this folder and %LOCALAPPDATA%\EU5 Ratgeber.

LICENSE

MIT, see LICENSE.txt. The photo in the mod and the program icon are under CC BY 2.0,
see NOTICE.txt. To read the saves the program comes with rakaly (folder
_internal\rakaly), a tool by other developers, also MIT: https://github.com/rakaly/cli
