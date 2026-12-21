# BugHosted

A platform that fuses: social networking, games, emulation, AI assistance, file hosting, tools, a crypto operations hub, a web crawler/search layer, music, chat and everything is encrypted for maximum privacy. It is open source but the main contributor is Max Hanna.

### Core Pillars
* Create, share, chat, meme, post, rank, vote, notify.
* Play: Wordler, Mastermind, Bug‑Wars RTS, Array descent, Ender micro‑game, retro ROMs via the Emulator.
* Build & host: robust file system powering media everywhere (thumbnails cached on demand).
* Explore & index the web: integrated web crawler + searchable dataset.
* Automate & analyze: Crypto-Hub (prices, wallets, rigs, bots) + HostAi assistant.
* Customize: themes, favourites, playlists, profiles, art, user settings.

### Security & Encryption
BugHosted is designed for full end‑to‑end encryption (E2EE) of sensitive user data, an implementation for quantum‑resistant cryptography. This mitigates “harvest‑now, decrypt‑later” threats, as well as any type of man in the middle attack. 
* Zero server plaintext access for private user content where feasible.  

---

## Component Overview
Concise purpose for each application component.

### Social
Social platform feed and interactions between users. Karma and level are pre-computed per user in `maxhanna.user_scores` (baked at start-up, then re-baked for one user whenever they post, comment, react or are reported), so the sidebar reads a stored row instead of counting activity per request. Any post can be reported to the moderators of its topic; reports deduct karma (never a level) until they are dismissed.

### SigInt
Signals Intelligence across the globe. View intercepted signals from around the world.

### Meme
Create and share memes reusable anywhere on the site — in chat, on the socials, or even as a display picture.

### Bug-Wars
Real-time strategy, massively multiplayer online game set in the near future. Create your base and compete against others for control over the map!

### Meta-Bots
A 2D pixel-art action RPG. Explore a story world with your MetaBot companions, fight enemies in real time, loot and upgrade gear, and climb the highscores.

### Chat
Chat system to connect you with your friends or groups of friends.

### Emulation
Web emulator for multiple retro consoles with autosave, server-side saved progress and netplay. Play the latest emulators including PS1, PSP and Nintendo 64, plus retro consoles like Sega Saturn, NES, Game Boy and Atari. Works on mobile and desktop with gamepad, keyboard or touch support.

### Array
The Array transports users down a seemingly infinite array. The further you go, the more experience you gain. Find items to make you stronger and fight other players for glory!

### Wordler
Can you defeat the Wordler? A word guessing game inspired from the NY Times website!

### Mastermind
The classic color/sequence guessing game inspired from the original board game.

### Marbles
Your favourite marble game from Windows 98, now playable in single-player and online multiplayer modes.

### Art
Submit your art to the site, browse the gallery, and have others rate and comment on your work!

### Files
Site-wide file storage & public sharing backbone. Anything publicly available in the filesystem can be used as an attachment anywhere on the site or shared publicly off-site for free!

### Calendar
The Calendar helps you remember important things — birthdays, milestones, reminders and more. Don't forget.

### Weather
Current weather by IP auto-detection or user-specified location.

### Todo
A todo list to keep yourself reminded of everything to do. Create your own lists and save reminders.

### Music
A music list to keep track of your favourite YouTube songs. Once added, the songs are displayed and a playlist can be selected from your profile page!

### Movie
A public movie and TV playlist board! Add YouTube shows, movies or video files. Every playlist anyone creates is publicly visible and playable by everyone, with no sharing toggles needed.

### Notepad
Jot down notes and share them with others. Saved news articles show up here.

### Contacts
Add your friends as contacts — simply go to a person's profile page and click Add as Contact to keep track of friends' contact information and profiles.

### News
Get the latest news on any subject from multiple different sources (both main and non-mainstream news).

### Crypto-Hub
Crypto Hub does many crypto-related things:
* Keeps track of crypto prices for the most popular coins.
* Shows your cryptocurrency wallet balance.
* Manages your cryptocurrency mining rigs (NiceHash API).
* Manages your trade bot (Kraken API).
* Views trading logs.

### Favourites
Share and keep track of your favourite links. Make a list of your favourites — other users can see and search for the links you added too! Track how popular your favourites are.

### Ender
Ender is a fast multiplayer arena where neon lightcycles race and duel. Players outmaneuver each other, lay down bike-walls to trap foes, and compete for survival and high scores. Retro pixel visuals, short rounds, and emergent tactics make every match intense and replayable.

### Bones
A 2D pixel-art action MMORPG. Create a hero, travel through dangerous regions, fight monsters in real time, party with other players, collect masks and gear, and climb the highscores.

### Racing
Multiplayer Grand Prix racing game! Challenge your friends and upgrade your ride across themed tracks with realistic car physics.

### DigCraft
A 3D multiplayer block-building game. Mine, craft, and build!

### D2Survivors
D2 Survivors: a Diablo-inspired action roguelike. Pick a class, fight through a full campaign across Acts 1-3, level up skills, loot gear and play solo or in co-op.

### Space: Evolves
A vertical roguelike space shooter. Evolve lasers, rockets or shields while the bug swarm adapts.

### MTG-Arena
A peaceful shared voxel world built on the DigCraft engine. Explore, gather, craft, build and level up with other players - combat is off.

### GrandTheft
A 3D multiplayer open-world crime game! Explore the city, fight and cause mayhem, customize your look, hit stunt jumps, and climb the leaderboards with friends.

### Planter
Create a list of your plants and have AI keep watch over their health and growth.

### Paint
A built-in image editor. Draw, paint and edit pictures in your browser, then save them to your files.

### Weaver
Remote dashboard for Weaver — view kanban data, send commands, and monitor your Weaver AI agent from anywhere.

### Top100
Create lists in topics and rank them according to a user voting system! Promote your favourite site, products, or create a ranking list on any topic.

### Theme
Change the site's theme! Share your theme with others or use a theme someone else has shared.

### HostAi
BugHosted's AI assistant. Chat with it, send images or videos, and get instant answers and help with anything.

### Crawler
Our search engine with a full database of uncensored results. Index your website or search our database for any information that can be found on the web.

### Notifications
Unified notification feed from every app on the site, including comments, reactions, follows, trades, games and login/security alerts. Filter them by category or search them.

### Recipe
Manage and view recipes with ingredients and instructions. Create and share your food recipes with others.

### Moderator
Moderation tools for site moderators and chat moderators: review reports, manage chat bans and appeals, assign roles, handle site bans and IP blackholes, and read moderation logs. Includes the Post Reports queue: reports filed from the feed, scoped to the caller's topics or chat boards, each upheld (karma penalty kept) or dismissed (penalty lifted).

### User-Events
Display of all recent user events.

### User
View user profiles, social stats, posts, comments, friends and account options.

### UpdateUserSettings
Settings for your profile, navigation menu, theme, notifications, active sessions and account security.

### eBooks
Your personal eBook library. Upload books in PDF, TXT or Word formats, give them covers and metadata, keep a private library, and share books with specific users or publicly in the community catalog.

### Conversion
Convert images, audio and video between formats, build TrueType fonts from pixel-art letters, get AI vision reports, download YouTube audio or video, and turn text into ASCII art.

### MediaViewer
Displays and caches image/video/audio with fullscreen.

### Help
Component capability overview displayed on screen.
