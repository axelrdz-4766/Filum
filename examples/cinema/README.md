# Two rooms, one change

This is a deliberately failing fixture for Filum 0.1.0-beta.1. The board is prepared in advance. It describes the two rooms before the change. Use a disposable folder and Node.js 22 or newer.

1. Copy this folder outside any existing project. Open a terminal in the copy, run `git init -b main`, `git add .` and `git commit -m "Cinema baseline"` with a configured Git identity.
2. Run `node --test --test-reporter=tap seats.cjs`. Expect three passes and one failure. When North sells out, it returns `ERR_07`. South already returns `Sold out`.
3. Open this folder in Filum and choose **Cinema.filum**. In **Box office**, each room has a **Sold out** step. Connect your agent via **Local MCP**. Ask “Show me the sold-out outcome for North and check what the customer sees.” Verify the selection and open the source.
4. Ask “Propose showing ‘No seats left’ here. Preserve South and successful bookings. Use the four checks in seats.cjs.” Review the proposed behavior, scope and test command. Only approve if they match. Ask the agent to implement the approved revision through Filum.
5. Run the same tests again. Expect four passes. Check `git diff -- North.js South.js seats.cjs` for the one changed string in North.js. The board can also be saved separately.

No agent? After step 2, replace `ERR_07` in North.js with `No seats left` and run step 5 to check the fixture independently. That tests the example only. Model outputs, tools and costs vary.

## En español

En una copia temporal, inicia Git y guarda la versión inicial como indica el primer paso. Abre **Cinema.filum**. Las dos salas tienen una salida llamada **Sold out**. Pídele a tu agente que te muestre la de **North** y comprueba el mensaje en la fuente. Propón cambiar solo `ERR_07` por `No seats left`. Revisa el alcance y las pruebas antes de aprobar. Al pasar de tres a cuatro pruebas correctas, confirma que el archivo de la sala Sur y las pruebas siguen intactos.

This example is distributed under the Filum Sustainable Use License 1.0 included with this release.
