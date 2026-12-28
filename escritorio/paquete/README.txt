FILUM  ·  {version}  ·  Think in systems. Build with AI.
Español → LEEME.txt

Extract the whole ZIP into its own folder. Keep Soporte next to Filum.
Close a previous version before switching. Keep a separate copy of your
boards outside the application folder.

{launch}

START WITH A DECISION

Open Ejemplos/Book.filum. Select “Are seats available?” and follow each
arrow to its outcome. Try asking which path the last person would take.
You can open and draw on this board without an account, Git or Node.js.

Choose Language on the start screen or Settings → Language on a board.
Automatic follows the interface language of the device or browser. Filum
uses English for languages other than Spanish. A switch keeps the words
already on a board, including your notes and any literal messages.

CONNECT YOUR USUAL CHAT

1. In Filum and your editor, open the same project folder. Start with
   a test copy. Repositories need Git. Mapping also requires Node.js
   (tested on Node 24). Restart Filum if you just installed them.
   Open or create a board in the project folder.

2. Choose Local MCP → Connect my agent, select your client and review
   the project and access. Start with Automatic for this project.
   Review which information your agent provider can receive.

3. For Codex Desktop, open Settings → Hooks. Check both controls before
   trusting them. They should call turno_filum on filum_proyecto.
   Start a new chat in your project folder. Restart your client if
   the tools are missing. Other clients have their own control settings.

4. Select a step and ask “What do I have selected?” If a code appears,
   check that it matches in Local MCP, then connect on that board.
   Try the question again. Verify the filename and the step. Stop if the
   agent tries to control your screen or edits outside the board.
   Filum cannot prevent every editor from writing to disk independently.

   Renew access, limit it to exploration or disconnect from Local MCP.
   The chat grant lasts 30 minutes. If the client lacks hooks, use a
   single-use link. Keep it private. It expires after three minutes.

TRY A CHANGE IN A TEST PROJECT

   “Map this project and show me where the booking can fail.”
   “Show me more detail here, on this board.”
   “When a room is full I want to see a clear message. Draft that change.”

In Controlled mode, review the proposed behavior, what stays the same
and the target folder. To continue in chat, choose Approve with tests
for chat only if you recognize the project and commands. Approve r1
approves that revision without authorizing tests. The number may differ.
Then ask “Fix it and check it.” Approve and run starts work immediately.

Open History → Review delivery to inspect the checks. Try the original
problem yourself. Refresh the map if the drawing is out of date. Save
writes the board to disk. Installed skills are optional.

WHAT WAS CHECKED

Check the input, unit and expected result before confirming an example.
A test using kilograms only partially covers a request about individual
items. Pending checks still need verification. Save again after the run
to keep the result with the board.

Exact JavaScript or Python examples and Checks only require Linux with
Bubblewrap and prlimit. These checks stay pending on other systems.
Regular commands you authorize can modify your project.

Keep a copy before creating a manual subflow if anyone on your team uses
an earlier version. Format 10 requires a compatible reader.

BEFORE SWITCHING VERSIONS

Save your boards. Disconnect the project in each linked folder before
moving the app. Restore an older app alongside a copy of an older board.
Avoid overwriting a new document with an older reader. SHA256SUMS lists
the files in this package and their digests.
