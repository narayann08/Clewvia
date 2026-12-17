# Phase 14 — The redesign

**Goal.** Every screen looks finished, and like it could only belong to this
tool. Nothing the app does changes. How it looks, reads and lines up does, from
the landing page through to the map.

## The idea

- **A survey of the ground.** The app maps a place so someone new can find their
  way around it. The look comes from survey maps: the same country at night and
  on pale paper by day, and a legend that says what the colours mean.
- **Height is how much the repository leans on something.** On the map, a
  folder's tint deepens with each step in how many files elsewhere import it, so
  the ones everything depends on are found before a label is read.
- **The loose end.** A resolved import is a line tied at both ends. One that
  couldn't be followed visibly stops short. That mark means the same thing
  wherever it appears, and it appears nowhere else.

## Build

- **The landing page.** The headline, a sentence on what the parser does and what
  the AI does, and the address field stand in the middle of the first screen, on
  plain ground. The app's own window follows straight under them. The page never
  names the repository.
- **Every feature has a picture**: what a change reaches, an explanation, a
  question, where to start reading, one kind of file at a time, and how an import
  is followed. Each is computed from the same stored result, with no model text.
- **Drawings build up once.** The first screen as the page opens, and each figure
  the first time it's scrolled to, in the order it's read. Nothing loops, and
  someone who has asked for less motion sees everything already there.
- **The first screen leads.** A large two-line headline, the second line in the
  accent. No badge above it.
- **The mark is a clew**: a ball of thread run out to a point, in the accent, the
  same line in the header and the browser tab.
- **The header** carries the mark, the sections in one tray, the theme, a quiet
  Sign in and one filled Get started.
- **The footer** says what a clew is, and links the sections and the legal pages.
- **A privacy policy and terms**, readable signed out and linked from the footer
  and the sign-in card. Every statement in them is about what the app does today:
  what's kept, what isn't, and which services see what. Who runs it and how to
  reach them is written once, for both.
- **Its sections**: why it's different (what the parser does beside what the AI
  does), Ask and Explain, what the map shows, how it works, the frameworks it
  knows, what it won't do. Then the address field once more, so nobody has to
  scroll back up to use it.
- **Ask and Explain each get a section of their own**, in the app's own pane. Each
  shows an answer the app really gave about the sample, copied as it came back:
  Ask with its lookup, Explain with what the model was handed. Never an answer
  written for the page.
- **The signed-in app**: the list of analyses, a run in progress, the map with its
  rail, tabs, details, explanations and Ask, the routes table, and the notice on
  an analysis too old to show.
- **One bar.** The map page had three stacked bars above the map. The repository,
  its commit, Map and Routes, and Run again move into the app's own bar, and the
  map gets the height.
- **One button for the theme.** It starts dark, and a press
  switches between light and dark, the new one growing from the button until it
  covers the screen. Someone who has asked for less motion gets a plain switch.
- **Getting in**: sign-in, sign-up, and the moment a workspace opens, on one quiet
  screen. While Clerk's form loads, its place says so. Someone already signed in
  who opens sign-in or sign-up is sent on by the server, not by Clerk's script.

## Type, colour and size

- National Park for headings and interface: it's drawn from park signs. JetBrains
  Mono for file paths, where the map relies on it to know how wide a name is.
- Two weights, with a third kept for headings and rare emphasis. Nothing in
  capitals with wide spacing, nothing in italics, no full stop after a heading or
  a label.
- Surfaces are a quiet paper grey, and a quiet slate in the dark. One accent,
  blue, the one colour not already meaning a direction or a failure: the
  selection, and the one button a screen is asking for.
- Green in and amber out, as before. The kinds of file keep a colour each, clear
  of the accent and of both directions.
- The folder tint is one blue in five steps, deeper the more is imported, and a legend on the map that gives them.
- Controls are the same size wherever they appear. The map keeps its scale.
- One set of line icons, drawn in the code. No new packages.

## What this changes from phase 13

- **The drawings are labelled.** Phase 13 kept them unlabelled because a name is a
  claim about somebody's code. These are claims, and true ones: the stored result
  for a real public repository, though the page leaves its name out.
- **The page ends on the address field**, after what it won't do rather than on it.
- **Ask and Explain show real answers.** Phase 13 showed only what the model was
  handed. The answers shown are ones the app gave, copied, never written for the
  page.

Its other rules stand: no claim the product doesn't do, no invented social proof,
light and dark, text capped by measure. Its drawings were static and now build
up once.

## Constraints

- Panels stay where they are and keep their jobs.
- In the app, nothing moves unless it was clicked. The landing page's drawings
  build up once. A colour may ease when the pointer is on
  something; nothing shifts, grows or loops.
- No behaviour changes, the theme button aside. Every button, count, message and shortcut does what it
  did.
- Nothing that says whose account it is appears on a public page: no
  organization, no member, no list of what they analysed. The one repository
  shown is a public one, and it goes unnamed.
- Every text colour can be read on what it sits on: 4.5 to 1 or better.

## Acceptance check

1. Open it signed out, in a browser with nothing stored: it's dark. The headline
   and the address field sit in the middle with the app's window under them, and
   the first paragraph says what the parser does and what the AI does. Scroll
   down: Ask and Explain each have their own section with a real answer, and each
   drawing builds up once.
2. Analyse `hagopj13/node-express-boilerplate`, open `services/` and select
   `user.service.js`. The map and the details match the window on the landing page.
3. Put a wrong address in either address field. The message under it is easy to
   read. Put a right one in and it still goes through sign-in to the analysis.
4. Sign in, and go through the list, a new run, a finished map, a selected file,
   an explanation, Ask, Routes, and an old analysis. Everything does what it did
   before, and it all looks like one piece of software.
5. On the map, the folders imported most are the deepest tint, and the legend
   gives the steps.
6. Press the theme button on each of those. The new theme grows from the button
   across the whole screen, both look finished, and the choice survives a reload.
7. Tab through the list and the map page. You can always see where you are.
8. Shrink the landing page to phone width. Nothing overflows sideways and nothing
   is too small to read.
9. Signed out, open sign-in: the card's place says it's loading until the form
   arrives. Sign in, then open `/sign-in` again by hand: it goes straight to the
   list without showing the form.
10. Signed out, open Privacy and Terms from the footer. Both read, and the sign-in
   card links to them.
