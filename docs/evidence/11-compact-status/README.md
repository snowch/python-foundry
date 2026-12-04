# Compact runtime status, issue #11

Application source candidate: 80498bf284bd8bd6ecaff0e9ba56256549c52a67. Built application with unchanged implementation source from this candidate (build before commit, version metadata identifies prior commit). Separate evidence branch contains only these evidence files and no application changes.

- 122-lesson build/check and full native/unit test output.
- Real browser tests: ordinary output, learner exception, cancellation, genuine runtime HTTP503 and recovered startup, verified offline save and fresh offline execution, corrupt-cache repair.
- 320/360/390/768/1440 px light/dark rendered pages, touch and keyboard focus return, reduced-motion status. Raw transition geometry in transitions.json.
- Native browser page zoom: Chromium Settings 200% selected, physical screenshots and DPR=2, no overflow in either theme.
- offline-paused.png is a genuine interrupted update (HTTP503); completed saved copy is retained. Final update journey results follow independent hosted tests.

No physical-device, independent review, CI or Pages publication claim.
