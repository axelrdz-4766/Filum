# Architecture questions for a specific change

Choose a question that could change the design. Compare state ownership, what a caller must know and what a person would observe for each option.

| Change | Question | Evidence |
| --- | --- | --- |
| API or library | What must still work for an existing caller with older data? | Call the consumer through its public interface. |
| Write | What happens after an interruption and retry? Which step must be atomic? | Interrupt a write to a test copy, resume it and read the result. |
| Screen | What should appear when responses arrive out of order? | Control the order and observe the screen. |
| Module boundary | Which dependency should be allowed, and who owns that decision? | Inspect imports and exercise the behavior. |
| Performance | Which delay, load or resource usage matters in practice? | Measure the same work before and after, in explicit units. |

If the same error keeps recurring, consider encoding the rule in an interface, type, test or dependency check. Keep the reason with the action so someone can revisit it later.
