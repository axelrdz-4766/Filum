<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Would you ship a parcel to three spaces?

[Español](../metodo/practica/README.md) · [Connect an agent](agents.md)

The customer entered three spaces in the address field. The sample program accepts the order. Your task is to make it ask for the address without changing what happens when the field is absent or contains a real address.

## Set up a practice project

1. Install Git and Node.js. In Filum Desktop, expand **Practice a code change** and choose **Choose folder and create project**.
2. Pick a folder outside a repository. Filum creates a new directory named `filum-pedido-…`, with a local Git repository on `main` and no remote.
3. The board opens at **Is it complete?** Follow **Yes** to see what the program does today. Try **No** to see where the customer would supply the missing information.

For a source build, you can instead run `./target/release/filum --practica "$HOME"` on Linux or macOS and open the displayed local address. Each invocation starts a new exercise. Reopen the existing folder to continue later.

## Decide what to change

Choose **Propose change here** at the decision. Select **Use the step's draft** or write your own request. Try “Ask for details when the address contains only spaces. Keep accepting valid addresses and asking for missing ones.”

With a [button profile](agents.md#use-the-buttons) configured, choose **Prepare change**. Read what the agent plans to change and preserve. Check that the target is the practice folder and the tests use `pedidos.test.mjs`. A provider may charge for its work.

Review the proposed revision before running it in **Controlled** mode. If the scope and checks look right, choose **Approve and run**. Compare the receipt with the actual behavior. Use **Save** to keep the board and its history. In English the practice starts as `order.filum`. Switching languages leaves the existing file name alone.

## Check it yourself

You can run the checks independently, even without a connected agent. In the newly created practice directory, run the following before and after the change.

```sh
node --test --test-reporter=tap pedidos.test.mjs
git diff
```

| Address | Initial result | Intended result |
|---|---|---|
| Three spaces | Packs the order | Asks for details |
| Avenida 7 | Packs the order | Packs the order |
| Missing | Asks for details | Asks for details |

Expect **two passing tests and one failure** at the start. A successful fix gives three passing tests with none skipped. The [program](../metodo/practica/programa.mjs.txt) may change. The [tests](../metodo/practica/pruebas.mjs.txt) should stay untouched. Their literal output and the file names are in Spanish.
