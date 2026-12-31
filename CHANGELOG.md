# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.24.0] - 2026-12-31

### Added

- **Zotero 11 support.** The plugin now declares `strict_max_version: "11.*"`
  in both its manifest and generated update manifests, and loads on Zotero
  11.0.1 (verified end to end) while keeping the Zotero 10 minimum version
  unchanged; Zotero 10.0.10 passed the regression smoke test.

### Fixed

- **Localization and bundle loading on Zotero 11.** The bootstrap now passes
  the host `Localization` constructor into the bundle scope and loads the
  bundle with `loadSubScriptWithOptions` (with a legacy fallback), so menus,
  settings and the reader translate pane no longer show raw Fluent IDs.
- **Item-tree submenu visibility on Zotero 11.** Boolean XUL attributes are
  set through the reflected properties (`hidden`, `checked`) instead of
  string attributes whose mere presence counts as true.
- **Word-card entry points in every library tab.** New
  `onLibraryViewLoad` / `onLibraryViewUnload` hooks inject and clean up the
  toolbar button per library view, keeping the Zotero 10 document-level
  fallback.
- **Split-screen reader startup race.** The split-view adapter now waits for
  the injected reader browser to finish loading `reader.html` instead of
  accepting an already-complete `about:blank` document.
- **Bilingual polling after view teardown.** The lazy queue now stops and
  notifies the session owner when the Zotero 11 SDT document throws a dead
  object error, instead of logging and polling forever.

## [1.23.0] - 2026-12-11

### Changed

- **The accurate recognition tier now names its models explicitly instead of
  inheriting library defaults.** It previously passed an empty model table to both
  engines, which meant "this tier uses the largest model in every sub-module" was
  a promise the settings pane made on PaddleX's behalf — and library defaults move
  with upstream minor releases, so a paddlex upgrade could silently change which
  models the tier loads. Every model is now written out in the sidecar with its
  measured size (HEAD against the model host, not quoted): PP-DocLayout_plus-L
  124.4 MB, PP-OCRv5_server_det 84.2 MB, PP-OCRv5_server_rec 80.9 MB,
  SLANeXt_wired 348.8 MB, RT-DETR-L wired and wireless 123.9 MB each,
  PP-LCNet_x1_0_table_cls 6.5 MB, PP-FormulaNet_plus-L 697.6 MB,
  PP-DocBlockLayout 123.9 MB. One choice deliberately departs from "largest":
  line-level text uses PP-OCRv6_medium (132.7 MB, the mid tier of v6) rather than
  the larger PP-OCRv5_server (165.1 MB, the top tier of v5), because measured
  character error rate on historical print favours it — 0.034 against 0.048 for
  OCRia-nano-1, 0.062 for Indra, 0.067 for Marker and 0.064 for Tesseract — while
  v5_server has no comparable published figure. Across generations the top tier of
  the older one can lose to the mid tier of the newer one, so that pick follows
  measurement rather than size. The explicit table matches the previous defaults
  exactly (checked against PP-StructureV3.yaml and PaddleOCR's own selection
  logic), so behaviour is unchanged; both tiers' selftests were re-run. Two newer
  and larger layout candidates — PP-DocLayoutV2 at 203.9 MB and PP-DocLayoutV3 at
  125.9 MB — were evaluated and **not** adopted: neither is in PP-StructureV3's
  sub-module defaults, and a mismatched label set would not raise, it would
  silently mislabel regions, which is the one thing formula and table preservation
  depends on. The planned A/B could not be run on this machine, so an unverified
  model does not enter a shipped tier. The cause turned out not to be the models
  themselves: two accurate-tier selftests had been running at once (a two-tier
  script that had already finished its light pass at 01:34, plus a standalone one
  started at 01:55), each needing several GB on a 15.8 GB machine, so the system
  killed one of them after the engines built — the symptom looked exactly like
  "the model does not fit". With only one running, the accurate-tier selftest
  completed end to end: fourteen models built, process peak about 5.6 GB, exit
  code 0.

- **Recognition now respects a hard size limit: no single model above 500 MB.**
  The cap removes the one model that broke it — the formula recognizer
  PP-FormulaNet_plus-L at 693.9 MB — so the accurate tier
  now sets `use_formula_recognition=False` and formulas are kept as the source
  page's own pixels in both tiers. This is not a trade-off chosen for size: all
  seven formula models in the PaddleX catalogue were measured against the model
  host, and none under the cap reaches usable accuracy. PP-FormulaNet_plus-L
  (693.9 MB) works but is over the cap; UniMERNet (1559.3 MB), PP-FormulaNet-L
  (690.9 MB) and PP-FormulaNet_plus-M (588.5 MB) are also over;
  PP-FormulaNet_plus-S (244.9 MB) emits broken LaTeX; PP-FormulaNet-S
  (220.9 MB) reads `\int` as "V i" and `\ell` as "C e l l"; LaTeX_OCR_rec
  (97.6 MB) crashes on real formula images across three paddle versions.
  Outside PaddleX, Texo (71 MB) is AGPL-licensed and degenerates to `FFFF…` on
  Chinese formulas, and mfr-1.5 (114 MB) lost to plus-L seven wins to four ties
  in a fair re-run. **The cost is stated plainly: no tier now produces formula
  source.** The accurate tier keeps eleven models totalling about 1150 MB with
  the largest single one at 347.9 MB (SLANeXt_wired); what remains of its
  advantage over light is aggregatable table structure, finer layout blocks and
  more accurate reading order. The settings pane and both locales were updated
  to match, including the corrected reason the light tier disables formulas
  (no usable model under 500 MB) versus tables (no usable model under 100 MB,
  since RT-DETR-L cell detection is 122.9 MB a copy and has no smaller tier).
  A second limit — memory and processor load — was also requested, and
  measurement shows only the light tier can meet it: the accurate tier bottoms
  out at about 6.5 GB of peak memory whatever is switched off (8.20 GB fully
  enabled, 6.65 GB without tables, 6.49 GB without tables or region detection,
  against 1.02 GB for light), because the cost sits in the base models rather
  than the sub-pipelines. Those figures are recorded in the development notes;
  whether the accurate tier survives is a product decision, not an
  implementation one.

- **Scanned recognition now defaults to the light model tier, and the settings
  pane states what each tier costs.** The tier selector already existed, but it
  defaulted to the full tier, so a first-time install downloaded about 1.86 GB of
  weights for a document that may contain no formula and no table. The default is
  now light — three models, about 53 MB on disk, every model under 100 MB — and
  the installer pre-warms only the selected tier, so one click lands 53 MB
  instead of 1.86 GB. The selector's labels now carry the download size
  ("Light (default) · about 53 MB", "Full (formulas and tables) · about 1.86 GB")
  and the description states the measured performance (roughly 7× faster, the
  same text lines with the same content), what light keeps instead of searchable
  structure (formulas and tables stay as the source page's own pixels), and that
  **both tiers fully support scanned pages** — layout detection and line-level
  OCR always run; the difference is only how formulas and tables are handled.
  Switching tiers does not reinstall: the new tier's weights download on demand
  during the next recognition, and the previous tier's stay on disk until
  "Repair (reinstall)…". The default is asserted in one place per layer
  (`addon/prefs.js`, `DEFAULT_MODEL_TIER`, `MODELS_DEFAULT`) with tests on the
  sidecar argv that the installer and each batch actually build; the tier was
  re-verified end to end after the change — `--selftest` with no `--models` flag
  builds exactly the three light models and reports the light tier, and
  `--models accurate` still builds all twelve.

- **A second sweep for smaller and better recognition models, this time outside
  PaddleX, found nothing to adopt — and one number worth remembering.** The first
  sweep exhausted PaddleX's 300 official weights; this one looked past it, at
  equivalent models on other runtimes and at the small CPU parsers released
  through 2026. RapidOCR is the same PP-OCRv6 small pair in ONNX with int8
  quantization — slightly smaller, 4–5× faster on CPU, but text only, and the
  plugin already runs paddlepaddle. DocLayout-YOLO carries an `isolate_formula`
  class but its ONNX export measures 71.8 MB, three times the 22.7 MB layout
  model already in use. OCRia-nano-1 is the strongest CPU table-and-layout model
  found (30 MB of weights, 8.1M parameters, 426 ms per page on one core,
  ParseBench-2 tables 59.5 against Indra's 47.6) but its own paper states that
  equations on scanned pages are not recovered at all, it does no charts, and it
  ships as an ONNX backend for LiteParse rather than a standalone program. The
  0.8B–1.2B vision-language tier (GLM-OCR, OvisOCR2, TeleOCR, PaddleOCR-VL) is
  genuinely more accurate — 94–97% on OmniDocBench, one model in place of twelve
  — but lands at 1.6–2.4 GB and is markedly slower on CPU, so it fails the size
  constraint that prompted the question. The one candidate actually run end to
  end was Indra OCR 1.1.2, installed into an isolated virtual environment: on the
  same six Chinese scanned pages at the same 200 dpi it finished in about 1.4
  seconds against the light tier's 207, and its 50 lines against the light tier's
  54 turned out to be the same 50 real lines — the light tier's four extras are
  page numbers and garbage characters (`1`, `福`, `暐`, `∆`). What it does not
  produce is layout blocks, and preserving formulas and tables as source pixels
  depends entirely on the region boxes the layout model emits. Its optional math
  model (+19 MB) was measured too and does not work: all six test formulas score
  below the 0.9 confidence gate (0.41–0.78), and bypassing the gate yields
  truncated `\mathrm{}` fragments. Formulas now have five independent dead ends
  behind them. The tier structure stands.

- **The one clean small formula model found outside PaddleX was measured and lost
  on accuracy — and the first measurement of it was wrong.** Pix2Text mfr-1.5
  (`breezedeus/pix2text-mfr-1.5`, MIT) is the only candidate that is simultaneously
  under 100 MB per file (encoder 83.46 MB + decoder 30.54 MB = 114.0 MB, 29.75M
  parameters), cleanly licensed, backed by its author's own evaluation on 485
  hand-annotated real formula images, and callable standalone. It is 6.1× smaller
  than the shipped PP-FormulaNet_plus-L and decodes roughly 10× faster (6.9 s
  against 67.4 s for five formulas). On eleven same-image comparisons (five clean
  layout crops plus six Chinese-and-noise stress cases) it lost seven to nil with
  four draws: the shipped model produced semantically correct LaTeX on every clean
  formula while mfr-1.5 degenerated on two of them, and on the Chinese cases it was
  both more accurate and cleaner. Neither model recognizes Chinese characters
  inside a formula, so language was not the differentiator. The first run of this
  comparison reported the opposite result, and that run was invalid:
  `formula_recognition.yaml` defaults `use_doc_orientation_classify` and
  `use_doc_unwarping` to true, and the harness had switched off only layout
  detection, so every formula crop was passed through an orientation classifier and
  a UVDoc dewarping model before recognition — small formula crops do not survive
  that, and the shipped model emitted pure hallucination (`\angle D O D=\angle
  D O D=…`). PPStructureV3 explicitly disables both when it calls the formula
  sub-pipeline; matching that reversed the conclusion. The general lesson is
  recorded with it: benchmarking a sub-model in isolation requires checking the
  parent pipeline's defaults, because a model's standalone behaviour can differ
  from its in-pipeline behaviour by an order of magnitude, and the way to tell
  whether a harness is lying is to hold a known-good path's output as the baseline.

- **The accurate recognition tier is gone; a remote tier takes its place.**
  The two constraints that prompted the change ruled the tier out completely
  rather than trimming it: it bottoms out at about 6.5 GB of peak memory whatever
  is switched off, because the cost sits in the base models rather than the
  sub-pipelines, and with the largest model already at 347.9 MB against a 500 MB
  cap there was nothing left in it to trade for the formula recognizer it had
  lost. Shipping a tier that cannot be configured into compliance is not a
  product decision worth making, so `--models` now takes two values: `light`
  (the default, unchanged — three models, about 52 MB, 1.02 GB measured peak) and
  `api`, which downloads no weights at all and runs the recognition on a hosted
  endpoint instead. The remote tier takes two new arguments, `--api-provider`
  (`paddleocr` or `mineru`) and `--api-token`, both surfaced as settings rows.
  Because it loads nothing, its local footprint is a Python process and a network
  call; the installer no longer pre-warms any weights when it is selected.

- **The remote tier sends one image per page, not the PDF.** The hosted document
  endpoint truncates a PDF longer than ten pages to its first ten, and that
  server-side setting cannot be changed on a managed service — a 300-page scan
  would silently come back as ten pages of recognition. Submitting per page also
  respects the page range the user actually asked for. One page costs one
  request: `recognize_page` asks the structure pipeline and the OCR pipeline for
  a `predict` each, and the remote backend answers both from a single response
  when the input image is unchanged, so the quota is not spent twice per page.
  The response needs no translation on the way in — the endpoint documents its
  `prunedResult` as the local `res` field with `input_path` and `page_index`
  removed — so a thin shim (`_ApiResult` and friends) presents it in the shape
  `recognize_page` already expects, and the recognition, grouping and JSON
  contract code is shared verbatim between the two tiers. The remote tier also
  runs formula recognition server-side, which the light tier cannot: it is the
  only configuration in the plugin that produces formula source.

- **MinerU is declared as a provider but deliberately not connected.** Its
  lightweight agent endpoint needs no token and would have been the easy win,
  but it returns Markdown only, is rate-limited by address rather than by
  account, and caps documents at fifty pages — none of which is the problem: it
  returns no per-region coordinates, and every downstream consumer of a
  recognized page (the overlay mask, placing translated text back, the coverage
  figure that decides whether a page was missed) is built on those coordinates.
  The precise endpoint does return structured JSON, but whether each item
  carries a usable bounding box has not been confirmed against a real response,
  so that path raises a descriptive error instead of quietly handing back pages
  with no coordinates. PaddleOCR is the connected provider; connecting MinerU
  needs one real response inspected first. Both the tier selector and the
  sidecar documentation state the two costs plainly: document images leave the
  machine, and the free allowance is per page per day (3000 pages per user per
  model for PaddleOCR, over which the endpoint answers 429) on an endpoint the
  upstream describes as free for a limited time rather than free indefinitely.

- The remote tier's self-test makes one real request rather than only building
  engines, so an invalid token or an exhausted quota surfaces at install time
  instead of on the first page of the first document.

### Fixed

- **Scanned formulas and tables are no longer destroyed by the light
  recognition tier.** The renderer overlays translated text onto the loaded
  source PDF, so a formula or table region survives untouched as long as
  nothing is masked or drawn over it — the layout model emits those regions'
  boxes whether or not the sub-pipelines are built, which means the 1.3 GB of
  formula and table weights buys searchable LaTeX and aggregatable table
  HTML, not the presence of formulas and tables at all. Two defects were
  throwing that away. First, with formula recognition off the sidecar handed
  the region's OCR garbage out as LaTeX (`0e−x2dx =√π/2`), which the plugin
  recorded as a native formula — so it skipped the vision model, skipped the
  screenshot fallback, and painted the mistranslated garbage over the
  original. Second, the line-level OCR read the formula symbols and table
  cells as ordinary lines; those lines matched no text block, became orphan
  paragraphs, and were masked and translated in turn. The sidecar now emits
  an empty LaTeX when the formula sub-pipeline is off (the plugin skips empty
  formulas wholesale) and drops OCR lines whose centre falls inside a formula
  or table region, recording the count in `diagnostics.warnings`. Measured on
  a page with a title, a paragraph, two formulas, a table and a figure, both
  tiers send identical content to translation; the full tier still returns
  real LaTeX and table HTML, the light tier keeps the regions as source
  pixels — with three models and 52.7 MB instead of twelve and 1.86 GB. The
  suppression deliberately stops at formula and table regions: the first cut
  also covered figure regions, and on a real machine a scanned slide whose
  whole page the layout model had labelled `image` lost all eighteen of its
  text lines, leaving the page with no translation at all.

- **Bilingual interlinear translation no longer silently fails to restart from
  the reader context menu after the reading view was torn down.** When the SDT
  view's injected blocks were removed (a re-render, or leaving reading mode),
  the lazy queue stopped but the launcher kept the dead session as active. The
  context-menu entry reused that dead handle and showed nothing, while the
  sidebar toggle (which stops the old session first) recovered. The queue now
  reports self-stop, the launcher clears the dead session and refreshes menu /
  sidebar state, and the reuse path checks liveness before reusing a session.
- **OpenAI-compatible endpoints whose base URL is not `/v1` no longer return
  404.** The URL normalizer forced `/v1/chat/completions`, turning Zhipu GLM's
  `…/api/paas/v4` base into `…/v4/v1/chat/completions`. It now preserves the
  base's own version segment (`/v1`, `/v4`, …) and only adds `/v1` for a
  version-less base. The formula extractor shares the same fix.
- **A cache lookup error no longer fails a whole translation batch.** The
  interlinear cache lookup let a `crypto.subtle.digest` rejection propagate to
  the queue, failing every paragraph in the batch; it now degrades to a cache
  miss and translates normally.
- **The reader-toolbar bilingual button now reports startup failures.** A
  failed start was an unhandled rejection with no visible feedback; it now
  shows an actionable error dialog.
- **Batch fallback no longer renders a raw JSON envelope as a translation.**
  When a model returned a multi-element `{"translations":[…]}` envelope for a
  single paragraph, the whole JSON string was rendered as the translation; the
  paragraph is now marked failed (original preserved) instead.
- **An empty cached translation is treated as a miss, not a failure.** A
  corrupt or externally written record with an empty translation string made
  the paragraph fail without ever reaching the engine; it is now re-translated.
- **The item-tree entry reports "cannot determine the current reader" when the
  reader is not found**, instead of the misleading "document-structure session
  could not be established" message that pointed at the wrong cause.

### Documentation

- **Why scanned recognition has no middle size tier — measured, not assumed.**
  With the 1.86 GB accurate tier rejected as too large, every one of the 300
  official model weights was sized, then the table and formula candidates were
  run head-to-head on their own pipelines (the earlier synthetic-page test never
  reached the table branch at all, because the layout model labelled the whole
  page `image`). Formulas have no usable small model: `PP-FormulaNet-S` at
  223.6 MB does not merely carry tokenizer noise like the shipped
  `PP-FormulaNet_plus-L`, it misreads the symbols themselves (`\int` as `V i`,
  `\ell` as `C e l l`, `\frac` as `U f r a`), and the only sub-100 MB candidate,
  `LaTeX_OCR_rec`, crashes on real formulas. Tables do have small dedicated
  models — `SLANet_plus` at 7.6 MB reproduces `SLANeXt_wired`'s 348.8 MB output
  exactly on regular tables, seven times faster — but it applies `colspan` to
  header rows and invents empty cells on merged-cell tables, and the two
  `RT-DETR-L` cell detectors (123.9 MB each) are the only tier that exists and
  are loaded unconditionally whenever table recognition is on. The one swap
  worth making saves 341 MB of 1859 MB and introduces a class of errors, so the
  recorded conclusion is that recognition is a two-option trade: 1.86 GB for
  searchable LaTeX and table HTML, or 52.7 MB for formulas and tables preserved
  as the source page's own pixels.

## [1.22.0] - 2026-11-24

### Added

- Scanned-page recognition (experimental). Full-text translation now classifies
  every page before parsing: digital pages keep using OpenDataLoader, while
  scanned pages and pages whose text layer is garbage (early OCR output with a
  broken ToUnicode map — the most invisible source of missing content) are sent
  to a local recognition sidecar that restores text, formulas and tables from
  small CPU-capable models (layout, line-level OCR, formula recognition, table
  structure). A document OpenDataLoader cannot read at all — a pure scan — no
  longer dead-ends at "no text": a pdf.js probe sizes the pages and the whole
  document goes through recognition. The sidecar ships inside the plugin and is
  set up from the settings pane: one click installs the Python runtime, the
  dependencies and the model weights, and fills in the sidecar command, so no
  command line has to be copied by hand. Nothing is dropped silently: every
  page ends up either recognized, explicitly empty, or skipped with a recorded
  reason (rotated, sidecar not configured, batch failed, cancelled), and the
  completion summary counts each category.
- Recognition runs in batches with checkpoint manifests, so a long document
  only ever risks the batch in flight and can be continued with "Translate
  page range…" (which merges into the existing translated attachment).
  Suspect pages (detected-region coverage far below normal — the signature of
  a layout miss) are retried once at higher resolution and, if still sparse,
  keep their results with a "sparse" note rather than being discarded.
- Recognition results are now checkpointed per page under the Zotero data
  directory. Re-running recognition on the same source file resumes from the
  pages already recognized — they are not re-sent to the sidecar — and the
  completion line reports how many pages were carried over. The checkpoint is
  keyed to a source fingerprint (modification time plus size): a replaced file
  discards the old state, because stale coordinates on new pages are worse
  than no recognition. Full-document runs clear the checkpoint on success;
  page-range runs keep it, so the next range picks up where the last one left
  off.
- Recognized tables now keep their structure. The sidecar's table HTML is
  parsed in the plugin (no DOM dependency — a quote-aware scanner built for
  the narrow table/tr/td/th grammar) into rows and cells with colspan and
  rowspan, including the grid column each cell lands on after rowspan pushes
  later rows aside. Cell boxes are approximated by dividing the table region
  evenly, since HTML carries no coordinates. Tables whose HTML is missing or
  unparseable fall back to region-only registration, as before. Table regions
  themselves still keep their source text, matching the product decision for
  digital documents.
- Recognized pages are now aggregated into the document-level analysis: body
  text joins `filteredText`, headings and tables join `filteredMarkdown`
  (table rendering is shared with the digital path), and tables/formulas/
  chart areas join the document summaries. Digital pages keep their existing
  aggregates verbatim — the merge replaces only the pages recognition touched,
  spliced by page-span bookkeeping, so mixed documents don't lose heading
  levels or list structure. Before this, the document-level view of a scanned
  page was blank: only the per-page assemblies carried the content. The
  zero-paragraph failure path now also records an audit line when the sidecar
  recognized pages and the document has text but the assemblies came out
  empty — the one case where content could still be lost.
- The Python runtime the recognition sidecar needs is now distributed by the
  plugin instead of by the user. A shipped manifest declares which artifact
  belongs to which platform (six: Windows/macOS/Linux × x64/arm64) and where
  the upstream checksum list lives; at install time the plugin fetches that
  list, downloads the matching artifact from a mirror (falling back to the
  canonical source), verifies the bytes, extracts to a staging directory,
  probes `python -V`, and only then moves it into place. The settings pane
  gained a "Recognition runtime" row with status check and install/repair;
  progress shows in the Zotero main window. The manifest deliberately stores
  no per-artifact fingerprint — the checksum list published with the release
  is the trust anchor, fetched fresh at install time. Verified against the
  2026-11-10 release of python-build-standalone (CPython 3.12.16): all six
  artifacts exist, the education-network mirror carries byte-identical
  checksums, and two artifacts were downloaded and hashed end to end.
- The recognition environment is now installed in one click. The previous
  path asked the user to install Python, run `pip install`, and copy a command
  line into the settings; any one of the three steps failing meant no
  recognition at all. One install now does all four steps in order: the
  managed Python runtime, the bundled sidecar script materialized into the
  Zotero data directory (a packed install keeps it inside the XPI, where it
  cannot be executed), `pip install` against the fastest reachable package
  mirror, and a `--selftest` run that builds the recognition engines and
  pre-downloads the model weights — so a stalled model download happens
  during installation instead of halfway through a translation. The sidecar
  command is filled in automatically, and the install is refused to look
  half-done: a failed step throws with the tail of its output (version
  conflicts, missing mirror packages, architecture mismatches all print
  there), writes no install marker, and leaves the command untouched. The
  settings pane gained a "Recognition environment" row with a four-level
  status (no interpreter / missing dependencies / command not filled in /
  ready), install and repair; the size and duration are stated up front —
  the first install fetches a few hundred megabytes and can take a quarter
  of an hour on a slow connection. Cancelling and timing out are reported as
  such rather than as a failed install, and an environment that is ready
  except for the command only gets the command written instead of a full
  reinstall.
- Formulas recognized by the sidecar carry native LaTeX and skip the
  vision-model crop entirely (the screenshot preservation path still applies),
  and the single-paragraph translation prompt now also protects `$…$` /
  `$$…$$` expressions verbatim, closing a gap where OCR formulas could be
  rewritten by the translator.
- Cancellation now takes effect between pages on the per-page translation path
  (previously a cancel waited for the whole document to finish translating).
- The recognition model weights now come in two sizes, selectable from the
  settings pane. The default ("Full") is unchanged and keeps every sub-model
  at its largest tier — text, formulas, tables and region detection, about
  1.86 GB of weights, the slow option. The new "Light" tier keeps every model
  under 100 MB and downloads only three of them (PP-DocLayout-M,
  PP-OCRv6_small_det, PP-OCRv6_small_rec — 52.7 MB on disk measured). A
  direct A/B on one scanned page — same image, same machine, only the model
  names and the three sub-pipeline switches differing — came back with the
  same number of text lines and the same text as the full tier (28 lines,
  identical), with the structure and OCR stages dropping from 353 to 51
  seconds, about seven times faster. The cost is real and is why the full
  tier stays the default: there is no usable formula or table model under
  100 MB, so the light tier turns those two sub-pipelines off entirely
  (formulas come back as ordinary text lines — the content survives, the
  LaTeX does not; tables are recorded as regions only) and its layout blocks
  are coarser (10 against 15 on the same page), which makes reading order
  and font-size estimates one notch rougher. Region detection is off too,
  which costs nothing because the sidecar never consumed its output. The
  tier is a new preference (`pdfParser.scan.models`), is passed to the
  sidecar as `--models`, is recorded in `--selftest`'s output as `modelTier`
  and in each batch's diagnostics, and applies to recognition runs started
  after the change — a batch in flight keeps the tier it launched with.
  Verified end to end on a real machine with a 56-page scanned document: the
  light tier recognized 54 text lines across the six scanned pages, and the
  finished translated attachment carries that content in the target language
  (the whole document came out at 7423 target-language characters). A second
  run reproduced the per-page line counts and coverage figures exactly, and
  the full tier still builds all twelve models and passes its self-test.
- A first cut of the light tier passed its unit test and failed on the real
  machine at the first step of the self-test: the two engines were built
  from one merged parameter dict, and `use_formula_recognition` /
  `use_table_recognition` / `use_region_detection` (plus the layout model
  name) are `PPStructureV3` arguments that the line-level `PaddleOCR`
  rejects outright with "Unknown argument". The sidecar now builds the two
  parameter sets separately — `_structure_model_kwargs` for the structure
  pipeline, `_ocr_model_kwargs` for the OCR pipeline — and only the names
  the second one accepts are handed to it.

### Changed

- The recognition weights now live inside the plugin's own directory
  instead of the user's home. PaddleX caches models under
  `~/.paddlex/official_models` by default, which the plugin neither owns nor
  cleans: uninstalling the recognition environment left hundreds of
  megabytes behind, moving the Zotero data directory did not move the
  weights, and another PaddleX user on the same machine shared the cache.
  The sidecar now redirects PaddleX's cache root
  (`PADDLE_PDX_CACHE_HOME`) to a `models/` directory next to itself, i.e.
  `ztransplit/scan-sidecar/models` under the data directory, so the whole
  recognition stack — script, environment marker, weights — travels with the
  data directory, is backed up with it, and is removed in one step by
  "Remove recognition environment". `--selftest` reports the directory it
  used, so the location is visible at install time.
- Scanned-page recognition now uses a Python that is already on the machine when
  there is a usable one, instead of always downloading the plugin's own runtime.
  The first cut of this looked done and passed every unit test, and was still
  dead on arrival: Gecko's Subprocess does not search PATH, so launching a bare
  `python` fails with "File at path \"python\" does not exist, or is not
  executable" even when the interpreter is right there on PATH — the feature
  never triggered and silently fell back to the download. A real Zotero 10.0.8
  run (isolated profile, QA harness) caught it; candidates are now resolved to
  absolute paths first, and the PATH search is shared with the Java locator so
  the two cannot drift. The same run also showed the three acceptance probes
  taking two seconds as separate cold process launches; they are now one
  `python -c` command, and the status query answers in under 300 ms.
  A system interpreter is adopted when it launches, reports 3.9 or newer, has
  `pip` (the dependencies have to be installed into that environment) and is
  64-bit (paddlepaddle ships no 32-bit Windows wheels — failing halfway through
  the install is the hardest kind to diagnose). Anything that fails a check
  falls through to the next candidate and finally to the managed runtime, so
  machines without a usable Python behave exactly as before. The settings pane
  says which interpreter is in use, and the one-click install states that the
  dependencies are installed into the system environment rather than quietly
  modifying it. Resolution is deliberately not cached: a cached answer would
  hide a Python installed while Zotero is open, and would keep reporting a
  Python that was uninstalled.

### Fixed

- **User-facing failure copy now follows one shape — what happened, the
  likely cause, and what to do next.** Roughly forty messages across the
  translation engines, the PDF pipeline, the Java and recognition-environment
  installers, the reader pane, bilingual reading and the dictionary chain
  gained a cause and an actionable next step pointing at an entry that
  actually exists (a setting row, a button, a menu item). Several guidance
  texts had tested wrong against their real causes: the "unreadable parsing
  component" dialog suggested reinstalling the plugin, which cannot fix a
  file Java cannot open; the "missing component" dialog on a slim install
  suggested reinstalling instead of "Download / repair…"; a recognized-but-
  failed scan batch told users to install a recognition environment that was
  already installed (the configured/uninstalled cases are now told apart via
  the sidecar command pref, and a fully rotated page set gets its own
  message); parse timeouts and translation-endpoint timeouts shared one
  bucket, so the advice to "raise the parse timeout" fired for network
  failures too.
- **Six messages lost their `$` in the Fluent placeholder and rendered the
  raw braces to users** — "Install failed: {ztransplit-detail}", "Detected
  Java {ztransplit-version}, but…", the batch-translation progress lines and
  their cache suffix, in both locales. A duplicate `err-jar-load` id, defined
  twice with different texts across two files (the losing copy was also
  broken), is now defined once. A new unit gate
  (`tests/unit/locale/ftlMessages.test.ts`) fails on `$`-less placeholders,
  on duplicate ids across locale files, and on zh-CN/en-US key drift per
  file, so none of these three shapes can ship silently again.
- **Raw error text is now classified before it reaches the screen** at the
  reader translate pane, the bilingual progress line, the bilingual and
  item-tree failure lines, and dictionary lookups: "HTTP 401: {response
  body}" becomes the key/rate-limit/server-error/network/not-configured/
  model-returned-garbage copy with the raw text kept in a truncated detail.
  The classifier is the settings pane's "Test connection" taxonomy promoted
  into a shared module (`core/translation/translateError`) that
  `friendlyOdlError` also builds on, so the two can no longer drift. The
  split-translation readiness error no longer leaks internal pref keys
  (`translate.deepl.apiKey`) — it names the gap in words. The unreadable-
  component message now carries the jar path from the JVM launcher output,
  the one signal that separates a path-character problem (emoji beyond the
  system code page) from a permissions problem.
- **The Java status row no longer reads an outdated runtime as "available".**
  A Java that runs but is older than 11 fails every parse with an
  `UnsupportedClassVersionError`; the row now reports the detected version
  and points at "Install / repair…". Java terminology in user copy is
  unified to "Java runtime" (运行库) and the portable runtime download size
  to ~40MB (the pane said 45MB in one place and 40MB in two others).

- **Scanned pages are recognized again — the empty result was the plugin's
  protocol reader, not the recognition engine.** The sidecar reports every
  text line's box as a flat array `[x0, y0, x1, y1]`, while the plugin's box
  normalizer only accepted the object form `{x0, y0, x1, y1}`. Every line
  therefore failed the "has a box" check and was dropped silently: the
  sidecar's `result.json` held 28 lines on page one, the plugin received
  zero, the page looked empty and no warning was recorded anywhere — the
  coverage figure still came from the layout regions, so nothing looked
  broken either. The same defect dropped formulas, tables and figure
  regions, since they share the normalizer. The unit tests had never caught
  it because their fixtures use the object shape, which no real sidecar has
  ever emitted. The normalizer now accepts the array form (and four-point
  polygons, the shape PaddleX's `dt_polys` / `rec_boxes` natively use, which
  the Python side already handled), and the regression tests use the
  sidecar's real shape. Verified on the affected machine: with the plugin's
  own conversion chain fed the sidecar's real output, page one yields 15
  text paragraphs and page two 3 (previously 0); a real-machine run through
  the QA harness persists 28 recognized lines on page one and 5 on page two
  where it previously persisted none, and the full pipeline then produces a
  translated attachment whose text is that recognized content in the target
  language.
- Recognition no longer fails outright on processors whose oneDNN build
  cannot convert a fused instruction's PIR attributes. PaddleX accelerates
  CPU inference with mkldnn by default; on such a processor the fusion pass
  emits an instruction whose attribute conversion is unimplemented
  (`ConvertPirAttribute2RuntimeAttribute not support
  [pir::ArrayAttribute<pir::DoubleAttribute>]`), so both inference paths
  raised inside `predictor.run()` while the engines still built without a
  sound — the install's `--selftest` passed and the failure only surfaced
  per page. Disabling mkldnn fixes it (verified on the affected machine: a
  page that recognized nothing came back with 28 text lines); turning off
  the new IR does not, because the new executor converts the program to PIR
  either way. With mkldnn off, the layout stage also segfaults on
  full-size pages, so in compatibility mode it runs on a copy scaled to
  1600 px on the long side (block boxes are mapped back to full
  resolution). The sidecar now probes one small image through both engines
  during `--selftest`, falls back to the compatibility mode when that
  signature appears, and reports the mode that works, which the install
  records in `env.json`; the sidecar reads it at startup, and if a page
  still hits the signature at runtime it records the mode and restarts
  itself in compatibility mode, so later batches start in it directly. The
  settings pane's status line says when compatibility mode is active,
  because recognition is somewhat slower without the acceleration.
- The recognition sidecar now reads PaddleX 3.x results correctly. The
  extraction path had never run against a real engine (every predict raised
  first), and once it did, three schema mismatches surfaced: the code read
  the result objects' `.json` property, which wraps the fields in an extra
  `{"res": ...}` layer, while the objects themselves are the dicts that
  carry the fields; layout blocks are `LayoutBlock` objects with `label` /
  `bbox` / `content` attributes, not dicts with `block_label` /
  `block_bbox` / `block_content` keys; and `rec_boxes` arrives as a numpy
  array of four-point polygons, which the box normalizer did not accept, so
  every text line was dropped for want of a box and only the layout blocks'
  text survived. A fourth latent defect sat next to them: the array handed
  to the engines could be read-only, which the layout stage's in-place
  region masking rejects. Together these turned a successful predict into a
  page with no lines.
- The per-batch recognition timeout default is raised from 10 to 30
  minutes. Every batch is a fresh sidecar process that loads both engines
  before the first page (about three minutes on the affected machine), and
  compatibility mode has no acceleration, so a two-page batch measured 682
  seconds there — the old default killed it mid-batch and the failure then
  surfaced as "the recognition environment is not ready", which pointed at
  the wrong thing. The preference still accepts 30–3600 seconds, and a
  timed-out batch is recorded as failed as before.
- Two defects that made the recognition paths unrunnable on Windows, both found
  by review after the runtime distribution and one-click install landed. First,
  the shared process runner prepended the JVM's `-Dfile.encoding=UTF-8` options
  to *every* external process on Windows — Python rejects `-D` outright, so
  every `python -V` probe, `pip install` and sidecar invocation exited with
  "Unknown option: -D" and the runtime install failed with a message about the
  network. Injection is now decided per executable (Java launchers only; Java
  callers pass it explicitly, the sidecar and the managed Python opt out), with
  a test that assembles the real argv. Second, the pip index table reused the
  wheel *file* hosts as simple-index hosts: the official entry
  (`files.pythonhosted.org`) has no `/simple/` index and answers 404, so on a
  network that can only reach the official source the install failed with "no
  mirror is reachable" while the connection was fine. The table now carries both
  addresses per entry (file host and index host), which for the official source
  are different domains.
- The recognition sidecar no longer misreports a broken engine. After a failed
  first construction the engine getters returned the still-unbuilt engine, so
  page one failed with the real cause and every later page degraded into a
  confusing "'NoneType' object has no attribute 'predict'" warning; the getters
  now keep raising the original error. `--selftest` also covers pypdfium2 — a
  separate wheel that fails on its own (missing VC++ runtime, wrong
  architecture) and that the engine-only check could not see — by importing it
  and rasterizing one blank page. Argument errors and an empty page spec now
  exit 1 as documented instead of argparse's 2, which the contract reserves for
  "partial success". Dependencies are pinned with upper bounds so the same
  requirements file installs the same behavior over time.
- The retry pass for coverage-suspect pages now clamps its resolution on the
  plugin side. At a base dpi of 600 the retry asked the sidecar for 900, the
  sidecar silently clamped it back to 600, and the same resolution was
  re-rendered while the manifest recorded 900 — a retry that looked like it ran
  and changed nothing.

## [1.21.1] - 2026-11-13

### Fixed

- Youdao's endpoints throttle consecutive requests, and the plugin neither
  recognised the throttle nor slowed down when it hit one. The official 智云
  API documents 411 (access rate limited) and 412 (long requests too
  frequent); the keyless demo endpoint answers burst traffic with a
  gateway-level `{"msg":"请求频率过快","errorCode":411}` — plus an
  undocumented 471 that appears in no Youdao error table — and a
  361-paragraph bilingual translation reproduced the pattern live: six
  segments translated, then a wall of failures, one raw error code per
  segment. The failure was doubly unhelpful: the codes fell through to the
  generic "Youdao translation failed (error code N)" message, and the
  existing 429 backoff never fired because it keys off the HTTP status while
  these throttles arrive as HTTP 200 with a JSON errorCode. Both engines now
  share a module-level throttle gate: a throttled response extends a shared
  cooldown window (≈15–30s, jittered), every in-flight and later segment
  queues in front of it instead of hammering the endpoint, the throttled
  request retries itself (up to three attempts — the 智云 path re-signs on
  every attempt, since the API rejects replayed salt+curtime pairs with
  207), and only after the final attempt does the segment fail, with a
  message that names the throttle and carries the raw code. Other error
  codes keep their semantics.

### Documentation

- The settings pane now says what the throttle means and what to switch to.
  The keyless Youdao description warns that consecutive requests are
  rate-limited — the bilingual view requests paragraph by paragraph, so long
  documents hit the limit easily — and points at the official Youdao engine,
  the zotero-pdf-translate plugin (several free services inside) and AI
  translation (OpenAI-compatible) as alternatives. The official Youdao
  engine's panel gained the description it never had (official open API,
  better quota and stability, trial credit for new accounts, recommended for
  long documents), and the throttle failure message itself carries the same
  pointer.

## [1.21.0] - 2026-11-11

### Added

- Youdao translation, as two engines following the existing Bing / Bing-web
  split. "Youdao" is the official 智云 text-translation API
  (openapi.youdao.com), signed with signType=v3 from an app id and secret you
  create in the Youdao console — the domestic provider for users who cannot
  reach the others, and the only new engine whose failures are diagnosable
  down to the cause: the API's error codes are mapped to actionable messages
  (invalid app id, service not enabled for the app, signature check failed,
  invalid timestamp) instead of a raw number. The translation domain
  (general / computers / medicine / finance / game) and an optional glossary
  id are settings, and both are part of the cache identity — switching domain
  re-requests, because the domain changes the translation. "Youdao (keyless)"
  is the demo endpoint behind Youdao's web translator: no credentials, same
  risk class as Bing web (reverse-engineered, may change or stop without
  notice), and its failures are reported as failures rather than retried
  against another provider. Both engines are traditional MT, so neither uses
  the batch JSON path. The signature itself reuses utils/hash.ts, which gained
  a string entry point that resolves WebCrypto from the bundle scope and then
  from the main window; when no digest can be computed the request is refused
  rather than sent unsigned.

### Removed

- The Google engine's silent fallback to the keyless Bing web endpoint. It was
  added so the default engine would still answer on a network where Google is
  blocked, and it did — but it also meant a user who selected Google and got a
  translation had no way to know which provider had actually answered. The
  reported symptom was exactly that: switching the engine to Google mid-session
  still produced translations, so the switch looked like it had not taken
  effect. A failed Google request now fails with Google's own error (timeout,
  429, 5xx), on every paragraph, with no session-sticky marker and no second
  provider behind the user's back. Switching engines is the user's decision:
  the settings pane's network-region selector recommends the keyless Bing web
  engine for mainland China, and that engine is now listed in both READMEs
  next to the others. The now-dead fallback note in the selection pane and the
  two Fluent messages that described it are gone.

### Changed

- The initial network region now follows Zotero's interface language instead of
  always starting at "automatic". A Simplified Chinese interface is treated as
  mainland China, where the Google endpoint is unreachable, so the keyless Bing
  web engine becomes the default; any other interface language is treated as
  global and keeps Google. Previously a mainland user who never opened the
  settings got Google by default and saw a timeout on every paragraph — the
  silent fallback that used to hide this is gone, so the default had to follow
  the region. No IP lookup and no timezone guessing: only the interface language
  the user chose themselves, and the inferred value is written into the region
  setting where it stays visible and changeable.

- Switching network region now also rewrites the settings the PREVIOUS region's
  recommendation had written. The gate used to accept only values still at their
  factory defaults, so a user who picked "Mainland China" (engine written to the
  keyless Bing web engine) and later picked "Global" kept Bing web — the region
  switch silently did nothing, which is exactly what "regions where Google works
  use Google" is meant to prevent. An engine the user picked themselves is still
  never overridden; only values the plugin wrote on the region's behalf follow
  the switch.

### Fixed

- The PDF translation pipeline resolved the engine configuration once per
  PARAGRAPH instead of once per run. `makeTranslator` called
  `createTranslator()` inside the per-paragraph callback, so every paragraph
  re-read the preferences, and a user who switched engines in the settings while
  a document was translating got a document whose early paragraphs came from one
  provider and whose later paragraphs came from another — one PDF, two
  translators. The cache identity was re-read per page for the same reason, so
  the first half of the document could hit the old cache while the second half
  wrote into the new one. Both are now resolved once, before the first
  paragraph, in the new pdf/translation/runTranslator.ts; the batch path
  already resolved once and is unchanged in behaviour.

- The bilingual view's translation blocks all read at one size and one weight,
  so a heading's translation looked like body text and a caption's looked like a
  heading. Each translation now derives its typography from the computed style
  of the original paragraph it sits under: the original's size scaled by 0.92
  and capped at 24px (the translation stays the second voice, and a display-size
  title does not produce a second title), the weight and the slant as-is, and
  the ink when it stays readable — the interleave layer already mutes with
  opacity, so a light-grey original would compound into illegible ink, and any
  colour whose contrast against white falls below WCAG AA for normal text is
  dropped in favour of the inherited ink. The font family is deliberately NOT
  inherited: an embedded PDF face may cover Latin only, and handing it to a
  Chinese translation renders tofu. Deriving once per block is enough — a block
  element is created exactly once per paragraph per session, and every later
  re-render (read-aloud highlighting, a mode switch) rewrites only its children.

- The session translation cache ignored the glossary and the custom headers.
  Its key carried the engine, model, credential tail, endpoint, prompt
  template, language pair and text — but not the two settings that change what
  the model answers without touching the engine's wire identity. Editing the
  glossary therefore changed the persistent cache's fingerprint (a correct
  miss) while the in-memory LRU still held the pre-edit translation, so the
  same paragraph came back with its old wording until Zotero restarted. That
  contradicted the documented promise in both READMEs ("editing the table
  keeps invalidating affected translations") and reached every per-paragraph
  path: the selection pane, the PDF split view, the bilingual view and the
  word-card model layer (the batch path has no session cache and was never
  affected). The glossary and header dimensions now go through one shared
  helper (contentConfigParts) that both engineCacheIdentity() and the session
  key use, so an edit invalidates both caches or neither; a blank or
  whitespace-only value still counts as "none" and does not churn the key.
  Azure's subscription region joined the session key too — another region is
  another Translator endpoint — and engineCacheIdentity() folds a non-default
  region into the persistent fingerprint, while MT credentials deliberately
  stay out of it (the account behind a machine-translation key does not change
  the translation, so folding it in would only force a needless
  re-translation of the corpus; that rule is now written down instead of
  being an accident of the branch structure).

- The model budget table overestimated the context window of two presets the
  settings pane ships. `moonshot-v1-8k` (the "Kimi" preset's pre-filled model,
  really 8k input / 4k output) was matched by the `kimi|moonshot` family rule
  at 131072 / 8192, and `step-2-16k` (the "StepFun" preset) had no rule at all
  and fell back to 128000 / 16384. Both directions are the ones the module's
  own comment calls unsafe: the default batch budget could then ask for more
  input plus output than the model's window holds, so every batch failed and
  degraded to per-paragraph after burning its retries. The Moonshot v1 tiers
  (8k / 32k / 128k) and step-2-16k now have their own rules, ordered ahead of
  the family fallback, and a test pins the derived input-plus-output budget
  inside each model's real window.

- The custom OpenAI-compatible engine sent its single-paragraph request
  without a timeout, and so did the Azure Translator and DeepL calls. A
  hung or unreachable endpoint then blocked a paragraph until the operating
  system's network timeout (about 60–120s) — worst exactly where the custom
  engine points users, at a self-hosted Ollama or LM Studio — and the
  single-paragraph translator has no cancellation channel to cut it short.
  The custom engine now carries the same 120s budget as the AI engine, and the
  machine-translation endpoints share one named constant
  (MT_ENDPOINT_TIMEOUT_MS, 10s) instead of a "keyless" one that only some of
  them used.

- The AI provider dropdown in the settings pane only echoed the configured
  endpoint on load. Pasting a preset's URL into the address field by hand left
  the dropdown on "no preset", so the pane's state disagreed with the
  configuration it was about to save. The dropdown now re-detects from the
  field's current value as it changes (and only the dropdown — the field
  itself is never rewritten under the user's typing).

### Documentation

- Both READMEs claimed the AI engine requests per paragraph and never uses
  batch JSON. It has used the batch path since the batch translator learned to
  derive its prompt from the user's template; the section now describes both
  shapes (full-text and bilingual pack paragraphs into one request, a
  selection goes out per paragraph).

## [1.20.0] - 2026-11-09

### Added

- Per-request glossary filtering. The glossary is no longer shipped whole:
  every model-backed request now injects only the entries whose source term
  occurs in the text being translated, so a 200-entry table stops spending
  context on terms a paragraph never mentions. Latin terms match
  case-insensitively as whole words ("AI" does not hit inside "said"),
  CJK terms as substrings, a phrase may span a line break, and the PDF
  extraction artifacts that used to hide a match — presentation-form
  ligatures (ﬁgure), soft hyphens, a hyphen the typesetter left at a line
  break — are normalized away first. Terms the text never mentions
  translate exactly as before, and the cache fingerprint still folds the
  whole glossary, so editing the table keeps invalidating affected
  translations. One debug line per request reports how many entries
  matched, so a glossary that silently matches nothing is diagnosable
  instead of invisible. The AI engine's per-paragraph batch fallback also
  carries the filtered glossary now — it used to drop the glossary
  entirely, contradicting the documented coverage of the single-paragraph,
  batched and fallback paths alike. The settings pane description, both
  READMEs and the preferences fallback text document the matching rules
  and their one deliberate limit: a term's other forms (an English plural,
  say) need their own entry.

### Changed

- The match fold (lowercase, ligatures expanded, apostrophes unified,
  whitespace collapsed) moved from the word-card sentence extractor into
  src/utils/textFold.ts and is now shared by the glossary matcher, so the
  addon has one definition of "two strings are the same for containment
  purposes". Behavior is unchanged and stays pinned by the existing
  sentence-context tests plus new ones for the utility itself.

### Fixed

- The custom engine's "Model" setting has a description. The message was
  defined as an empty value in both locales, so the English pane showed no
  help text at all — only the Chinese inline fallback rendered — and every
  build printed a localization warning about it. The Chinese wording now
  lives in the FTL with every other field, and English gets its own.

## [1.19.0] - 2026-11-09

### Added

- Selection translation on HTML-snapshot readers, and no plugin surface at all
  on readers the plugin cannot serve. Zotero's reader opens PDF, EPUB and
  HTML-snapshot attachments, and the Translate pane section, the bilingual
  block, the reader toolbar button and the reader context-menu submenu used to
  appear on all three alike — while every one of them except selection
  translation needs the SDT reading mode or the pdf.js internals, which exist
  on PDF readers only. A new `src/core/readerKind.ts` resolves a reader's kind
  (Zotero's `attachmentReaderType`, the content type, the `.pdf` filename
  fallback) and every reader-facing entry point gates on it: PDF keeps the full
  feature set; an HTML snapshot keeps selection translation in the Translate
  section (Zotero's text-selection popup carries the selected text on every
  kind); EPUB and undeterminable readers get nothing. An undeterminable kind
  fails closed — a missing feature with a debug-log reason, never a button
  that errors when clicked.

### Fixed

- The Translate section no longer disappears on PDFs. A reader tab's context
  pane renders the attachment's PARENT item (upstream
  `elements/contextPane.js` passes `parentID`'s item when the attachment has
  one), so the section's `onItemChange`/`onRender` hooks receive a regular
  item whose reader kind is "none" — keying the reader-kind gate on that item
  hid the section on every PDF. The gate now resolves the active tab's reader
  (the same `resolveCurrentReader` the pane itself uses) and only falls back
  to the item. Found on a real Zotero 10.0.8 through the QA harness and pinned
  by a unit test.
- A snapshot reader's selection now reaches the Translate pane.
  `_selectionRanges` is a pdf.js-view shape that EPUB and snapshot views do
  not expose, and `resolveSelectionText` dropped the popup event's text
  whenever the range read could not produce any — leaving selection
  translation dead on exactly the readers where it still works. The read now
  separates "nothing selected" (the DOM views' `getSelectionPosition()`
  returns null) from "selected but unreadable", and the latter takes the
  popup's text as the source of truth. PDF readers reach neither branch and
  are unchanged. Also found and re-verified on a real Zotero 10.0.8.

## [1.18.0] - 2026-11-07

### Added

- Menu icons for the five library context-menu entries. Each entry carries its
  own 16 px stroke icon — a document with swap arrows for full-text
  translation, a document with a page band for the page-range entry,
  side-by-side panes for split-screen translation, stacked panes for
  interleaved bilingual reading, and a single page with text lines for
  translation-only — drawn with `currentColor`, so the icon follows the text
  color in both light and dark mode. Gecko renders the checkbox checkmark in
  the same icon slot, so while split-screen or a bilingual session is live on
  the selected PDF that entry's icon swaps to a check mark and swaps back when
  the session ends; the underlying `checked` state is untouched and still
  serves as the no-CSS fallback. Icons are applied exactly the way Zotero's
  own MenuManager applies them (`menuitem-iconic` plus
  `zotero-custom-menu-item` classes and the `--custom-menu-icon-*` custom
  properties), so no extra stylesheet is needed. Verified on a real Zotero 10
  through the QA harness.

## [1.17.0] - 2026-11-05

### Fixed

- Progress popups that stayed on screen after the work was done. Two separate
  causes, both fixed. First, the parsing-component download popup never closed
  itself: it only armed a close timer on the downloader's terminal phases, and
  a fresh download ended at "verifying" — so after the first parse of a slim
  install the popup sat in the corner of the main window until it was clicked.
  The downloader now reports completion after a successful install. Second,
  the bilingual reading popup came back from the dead: the interleave view
  translates blocks lazily as the reader scrolls, so progress reports kept
  arriving long after the entry point had printed its "ready" line and armed
  its close timer, and each late report re-opened the popup the timer had just
  closed — with no new timer, so it stayed open for the rest of the session.
  Reports that arrive after the terminal line are now dropped instead.

### Changed

- Long-running operations now report progress on a single in-place row with
  Zotero's own circular progress indicator filling up as the work proceeds,
  instead of appending one text row per report. This applies to the bilingual
  reading sessions (paragraphs translated), the PDF translation pipeline —
  both the page-by-page phase used by the non-batching engines and the batch
  phase (chunks translated) — the Java runtime download and the parsing
  component download. A row per report used to stack dozens of near-identical
  "x/y" lines: a 56-page document produced 56 of them, which could grow the
  popup taller than the main window.
- Every checkbox option in the settings pane is now on for a fresh install, so
  a new user gets the full feature set instead of three features shipping
  switched off. "Translate automatically when an item is opened",
  "Use the structure tree to determine reading order" and "Return embedded
  images" now default to on; "Enable text translation", "Record looked-up
  words", "Enable OpenDataLoader parsing" and "Remove the original text of
  translated paragraphs" were already on. Installations that already exist
  keep whatever they had — a default only changes for users who never touched
  that setting. The trade-offs documented in the pane now apply as defaults:
  automatic translation sends one request per opened selection, the structure
  tree adds parse time, and embedded images add parse time and memory (in the
  default overlay rendering they are not drawn, because the source page
  already carries the figures).

## [1.16.1] - 2026-11-03

### Changed

- The pinned OpenDataLoader PDF parsing engine was upgraded from 2.5.0 to
  2.5.17, picking up seventeen upstream patch releases of parsing fixes that
  reach the plugin's analysis: table header rows are now recognized (table
  cells carry a header flag), adjacent text runs merge without phantom
  spaces or stray NUL characters, text hidden in PDF structure-tree
  artifact sequences stays out of the output, and the engine holds less
  memory on long extraction runs. Before landing, the new engine was run
  with the plugin's exact CLI arguments against six sample PDFs spanning
  papers, CJK text, two-column and rotated layouts: the JSON schema is
  compatible (the only additions are optional fields on table rows and
  cells), the extracted body text is byte-identical on every sample, and
  embedded figure extraction is unchanged. The Java requirement is
  unchanged (Java 11+). The slim install fetches the engine on demand by
  its recorded fingerprint, so the new version arrives on the first parse
  after updating — no action needed.

## [1.16.0] - 2026-11-03

### Added

- Paragraph-level linking in the bilingual interleave view. Selecting text on
  either side now highlights the matching block on the other side at the same
  time: select an original block and its translation lights up beneath it,
  select a translation and the original above it answers in kind. The highlight
  is one shared tint plus a 3px bar on the leading edge, the same weight on both
  sides, with no bolding and no size change; reference sections and horizontal
  bars stay out of it. Changing the selection moves the single focus, clicking
  empty space clears it, and keyboard selection behaves exactly like mouse
  selection. Translation-only mode does not link (the original is hidden
  wholesale, so there is no other side to correspond to), and switching modes
  or ending the session strips the temporary attributes again — including the
  ones placed on Zotero's own elements.

### Fixed

- Split-view divider dragging (issue #4). The report said "the divider jumps
  when dragged right, but behaves normally when dragged left", and the real
  cause is different from that description: event delivery was never broken — a
  window-level bubble-phase `mousemove` listener receives every drag event,
  including while the pointer is over a PDF pane. What broke was the coordinate
  space: once the pointer enters a pane, the events that reach this chrome
  window are retargeted out of the reader's content document and their `clientX`
  belongs to THAT document's space (measured on a real machine: values jumping
  between 20 and 340 while the pointer actually travelled 640→880 in chrome
  coordinates, an error of 600+ pixels), while `screenX` stays exact (measured
  638, 663, 688 … 888, one value per pointer step). Dragging right enters the
  right pane, whose content origin sits at chrome ≈632, so the error exceeds
  600px and the divider collapses or even runs backwards; dragging left enters
  the left pane, whose origin is near the chrome origin, so the computed ratio
  looks roughly right. That is the true source of the reported left/right
  asymmetry. The drag now takes the `screenX` travel as its input and treats the
  left pane's pixel width as the single source of truth, which also removes
  three direction-independent defects: the ratio arithmetic ignored the
  divider's own 5px, so the divider never coincided with the cursor (up to 4.5px
  off); `min-width: 200px` against the hardcoded [0.1, 0.9] clamp left about
  190px of dead travel at each end; and a swallowed `mouseup` left the drag
  latched on, resizing the panes on every later mouse move.
- Split comparison opens exactly one view per item. An item holding both an
  original PDF and its translation used to resolve two sources, so the item
  tree's split entry opened two split views stacked in the same tab deck, the
  upper one covering the lower and answering every mouse event. Each item now
  resolves at most one source PDF: the item's own PDF when it is one (the user
  picked the file explicitly), otherwise a child attachment, preferring a
  non-translation — the translation is the right pane's job — and taking the
  newest, degrading to the newest when the item holds only translations.
  Multi-select still opens one view per item. The right pane's choice is
  unchanged: `findExistingTranslation` in `runPipeline` still decides it.
- Translation failures now carry their reason instead of disappearing. Batch
  translation never throws — it reports failure only through `failedIndices` —
  and the engine's reason was dropped inside the batch function, so the
  bilingual progress line could only show "Unknown error" (reproduced on a real
  machine: an AI batch hit 429, all 95 paragraphs failed, and the progress line
  said nothing but "Unknown error"). `BatchTranslateResult` gained an `error`
  field and the per-paragraph fallback's reason now rides along with the
  result — it is the direct cause of that paragraph's failure, so it takes
  precedence over the batch-level reason — while `bilingualLauncher` records it
  on the same success-clear / failure-set terms as the per-paragraph path. A 429
  whose `Retry-After` asks for more than 120 seconds now ends in a dedicated
  "the server asked to wait too long" message instead of throwing the raw
  error: the selection panel used to show the whole HTTP 429 response body to
  the user. Once rate limiting is confirmed the batch stops asking for the
  remaining paragraphs instead of firing them one by one (reproduced: 7
  paragraphs all went out within 20ms and all came back 429).

## [1.15.0] - 2026-10-30

### Added

- In-text example sentences for word cards. Every dictionary lookup of a
  single word now also captures the sentence the word appeared in: the PDF
  selection's page position (pageIndex + rects, carried by the reader's
  text-selection popup) locates the page text, line clustering with
  column-aware x scoping finds the word's line, and sentence-boundary
  expansion (reusing the read-aloud sentence splitter) yields the sentence —
  stored on the card as an in-text context with the source item, its title,
  and the jump-back geometry. The same word met in another paper accumulates
  a second context (deduped per source item + sentence, capped at 20, older
  records without the field load unchanged). The word-cards tab renders the
  card's contexts as an "In-text examples" section; each row shows the
  sentence with its source title and page, and clicking it opens — or focuses
  — the document's reader at the captured position via the official
  Reader.open/navigate surface. Extraction failures (scanned pages, exotic
  layouts) degrade to a context-less card; lookups are never blocked by it.

## [1.14.1] - 2026-10-30

### Changed

- The bilingual reading view's translation styling now follows the mode, so
  salience tracks the translation's role. In interleave mode the original
  leads and the translation follows quietly: muted ink (74% opacity — the
  same hue as the original text, so light and dark themes both stay legible),
  one size smaller, and a neutral hairline on the leading edge as a scanning
  anchor; hovering a block restores full ink and adds a barely-there
  background. In translation-only mode the translation IS the body text, so
  it reads at full ink and inherited size with no decoration. The collapsed
  bar of per-paragraph show/hide went from the accent color to neutral gray
  to match. The accent color lives on in transient states only (loading
  placeholder, failure, read-aloud highlight) and in the peek mark, where the
  attention was explicitly requested.

## [1.14.0] - 2026-10-30

### Added

- Manual translation in bilingual reading mode (issue #3). Selecting text in
  the reading view shows a "Translate this paragraph" pill centered below
  the selection; clicking it translates the block the selection sits in — or
  retranslates it with the cache bypassed when a translation already exists.
  Blocks the session inventory missed (paragraphs the reading view rendered
  late) and containers it skips on purpose (lists, tables) get their
  translation slot injected on the spot, joining the progress count, the
  retry flow and read-aloud like any other block. Reference sections stay
  excluded, exactly like automatic translation.
- An attachment naming template. The new "Translated attachment naming
  template" field in the preferences pane accepts `{lang}`, `{title}` and
  `{date}` placeholders (for example `译文-{title}-{lang}`); leaving it empty
  keeps the built-in `Translated (<lang>) · <name>` shape. Existing
  translations created with the previous template are no longer detected as
  translations after the template changes, so a re-translation produces a
  fresh attachment instead of silently reusing the old one.
- Custom HTTP headers for the AI and custom (OpenAI-compatible) engines. The
  new multi-line fields in the preferences pane accept one `Name: value` per
  line and are sent with every request of that engine; a name that collides
  with a built-in header wins, which is the way to drive gateways that
  require a tenant id or a non-Bearer auth scheme. Invalid lines are rejected
  at the pane and never persisted. Changing the headers produces a different
  cache fingerprint, so affected translations are re-requested instead of
  being served from cache.
- Per-paragraph translation show/hide in interleave bilingual mode. Clicking
  a translation block collapses it to a thin bar so the original can be read
  on its own; clicking the bar brings the translation back. The state belongs
  to interleave mode only — switching to translation-only mode restores every
  block (there a hidden block would blank the paragraph entirely), and a
  drag-selection release never counts as a click.
- Page-range translation. A new "Translate page range…" entry in the item
  tree menu asks for pages such as `1-3,7` (single pages, closed ranges and
  mixes; full-width commas and dashes are tolerated; a malformed input is
  rejected outright instead of translating the wrong pages) and translates
  only those pages. Every other page is carried into the output PDF exactly
  as-is — no mask, no text removal, no formula screenshot — so a rotated or
  figure-only page outside the range no longer aborts the run. The
  VLM formula pass only visits selected pages, and the completion summary
  counts only what was translated. Repeated range runs merge into the
  existing translated attachment instead of accumulating copies: both
  artifacts keep the source's full page list in order, so newly translated
  pages replace the same positions in the existing file (the attachment item
  itself is kept, along with its title and source link) and translated pages
  accumulate in the file content across runs. A page-count mismatch, an
  unreadable file or any merge failure falls back to saving a separate
  attachment — the merged bytes are fully built in memory before anything
  touches the disk, so the existing translation is never at risk.
- A glossary. The new "Glossary" field in the preferences pane takes one
  `source=translation` pair per line (full-width colon accepted, at most 200
  entries) and pins those terms in every request of the AI and custom
  engines — single-paragraph, batched and the per-paragraph fallback alike.
  Terms not listed translate normally. Changing the glossary produces a
  different cache fingerprint, so affected translations are re-requested.
- An explicit output budget. The new "Output limit per request" field caps
  the tokens one model request may generate (0 = automatic). Reasoning-style
  models spend the budget on hidden thinking and can come back empty on the
  automatic ceiling (observed on StepFun step-3.7-flash); an explicit budget
  replaces the derived value on the single-paragraph, batched and
  per-paragraph paths, and the one escalated retry after an empty completion
  never exceeds it — the budget stays a real ceiling instead of being
  silently enlarged by the retry.

### Fixed

- A source PDF whose file name contains characters Windows forbids (for
  example `论文: v2?.pdf`, or a name ending in a dot or space) made the
  translated copy's write fail or produced a fragile name. Source names are
  now sanitized before they feed the translated attachment's disk file name
  and display title: forbidden characters become spaces, trailing dots and
  spaces are stripped, and names longer than 100 characters are truncated.
- A PDF downloaded as `PAPER.PDF` (uppercase extension) could end up with an
  empty content type and was then invisible to every "is this a PDF
  attachment" check, so its translation was skipped. The file-name extension
  is now the fallback signal when the content type is missing.

## [1.13.1] - 2026-10-24

### Added

- A continuous-integration workflow (`.github/workflows/ci.yml`). Every push
  and pull request now runs the full unit suite, the build, and the
  structure / jar-provenance / QA gates on GitHub instead of relying on local
  runs. Pushing a `v*` tag additionally builds both XPI variants (slim and
  full), generates the Zotero auto-update manifests
  (`scripts/make-update-manifests.mjs`), creates the GitHub Release with notes
  taken from CHANGELOG.md, and syncs the manifests onto the `release` tag that
  the plugin's updateURL polls — the step manual releases kept forgetting (the
  manifests sat at 1.8.1 from 1.9.0 through 1.12.2, silently disabling
  auto-update for five releases).

### Fixed

- ARM64 Linux devices (ARM laptops and boards that run Zotero) downloaded an
  x64 Java runtime that could not execute. The platform descriptor treated
  Linux as x64 unconditionally; it now detects the machine architecture
  (system info service, then the XPCOM ABI string, then `navigator.platform`,
  then `Zotero.isARM`) and fetches Adoptium's aarch64 build, exactly like the
  existing Apple Silicon path.
- The Linux java locator only tried `/usr/bin/java` and `/usr/local/bin/java`.
  It now enumerates `/usr/lib/jvm/*` first — where apt, dnf and pacman all
  install JDKs under unpredictable directory names — so an installed JDK is
  found even when PATH was never configured.
- When the Google engine fell back to the Bing web endpoint, the translation
  appeared with no indication of where it came from. The selection pane now
  shows a note under the result for the rest of the session ("Google was
  unreachable this session; this translation came from the Bing web
  endpoint"), so the provenance of the text is never invisible.
- The session-sticky Google fallback never cleared until a Zotero restart:
  after one failure, switching engines and back still went straight to Bing.
  Creating a translator for any non-Google engine now clears the marker, so
  returning to Google re-probes the real endpoint.
- The English README was missing the 1.13.0 features (the AI provider
  presets, the "Test connection" button and the mirror-racing downloads) that
  the Chinese README documented, and neither README explained that the slim
  installer downloads the parsing component and Java runtime on first use.

## [1.13.0] - 2026-10-23

### Added

- The managed Java runtime now downloads from a domestic mirror when one is
  reachable. The Adoptium assets API stays the source of the checksum (the
  trust anchor) and is itself reachable from inside mainland China, but the
  archive it points at lives on GitHub release assets, where a direct
  connection effectively never completes — the old code had no fallback, so
  "install the portable JRE" simply hung or failed. The downloader probes all
  sources concurrently (1KB range request), ranks them by latency, and takes
  the fastest, so whichever domestic mirror answers first is the one used.
  Two Adoptium mirrors are registered, Nanjing University's and Tsinghua's,
  with the official binary URL last as the global fallback. Mirror bytes are
  verified against the official SHA-256 before anything is extracted, and a
  mismatch or an unreachable mirror falls through to the next source, so a
  polluted or lagging mirror cannot install anything the official checksum
  does not attest. The mirror path is derived from the package name the API
  returns (`{base}/{feature}/jre/{arch}/{os}/{packageName}`), so new upstream
  patch releases need no table update. When the API itself is unreachable
  there is no checksum to verify against, and mirrors are deliberately
  skipped in that case rather than installing unverifiable bytes.
- More sources for the on-demand parsing component (the wheel that carries
  the OpenDataLoader jar). It previously raced the Aliyun PyPI mirror, the
  Tsinghua PyPI mirror, official PyPI, and the GitHub Release; three more
  domestic PyPI mirrors are now registered — Tencent Cloud, Huawei Cloud,
  and USTC — so six sources race concurrently and the fastest wins. All
  five domestic mirrors serve a byte-identical wheel (same SHA-256 as
  official PyPI), which the pinned PROVENANCE fingerprint verifies before
  anything is extracted; a failing or slow source simply loses the race.
  Excluded after testing: USTC's Adoptium mirror (stale — it only carries
  Java 17.0.9 and 404s on current releases) and the Huawei/Tencent/Aliyun
  Adoptium paths (no such path; they serve a portal page), which is why only
  Nanjing University and Tsinghua are registered for the Java runtime.
  Note that Nanjing University's Adoptium mirror has no Apple Silicon
  (aarch64/mac) build, so macOS ARM installs fall through to Tsinghua or the
  official URL — the probe mechanism handles this without a special case.
  Verified end to end on the real network from mainland China
  (`ZT_E2E_NETWORK=1`): the Nanjing University mirror's Windows x64 zip is
  byte-identical to the official checksum, and the full
  download-extract-probe chain completes in about 15 seconds, with the
  install landing under a Chinese (non-ASCII) data directory path and
  `java -version` succeeding from it.
- AI engine provider presets. The engine's three fields (endpoint, key,
  model) used to be free-text-only, so configuring them meant knowing what
  an OpenAI-compatible endpoint is, where to get a key, the exact URL shape,
  and a valid model name — real user feedback was "I don't know how to
  configure the AI API". The settings pane now has a provider dropdown:
  picking DeepSeek, Qwen, Zhipu GLM, Kimi, StepFun, OpenAI, Ollama, or LM
  Studio fills the endpoint and a recommended model name, usually leaving
  only the key to paste (local providers need no key at all). "Custom"
  remains for self-hosted gateways and vLLM. A model name the user edited
  by hand is never overwritten by a preset, and switching to Custom changes
  nothing. The five mainland providers were verified reachable (401/400 =
  endpoint alive, key missing); api.openai.com times out from inside
  mainland China, which is exactly why the presets matter there.
- A "Test connection" button for the AI engine. It sends one minimal request
  with the values currently in the form (not the saved prefs) and classifies
  the outcome into something actionable: key rejected, endpoint not found,
  rate limited, unreachable (the api.openai.com-from-mainland case), empty
  completion, or success. Before this, a misconfiguration only surfaced as a
  raw HTTP error at translation time, with no way to tell which of the three
  fields was wrong.

### Fixed

- Windows: installing the managed JRE no longer fails when the Zotero data
  directory contains non-ASCII characters (a Chinese Windows username, for
  instance). The install path launches its helper commands through a `.bat`
  file, which `cmd.exe` decodes with the console code page — CP936 on a
  Simplified Chinese system — so UTF-8-written Chinese paths arrived as
  mojibake and tar reported "path not found". The batch now starts with
  `chcp 65001`, switching that cmd session to UTF-8 before the command line
  is read. Measured on Windows: UTF-8 without the codepage switch fails on
  Chinese paths and succeeds on ASCII ones; with it, both succeed. (UTF-16LE
  batch files were tried first and do not work at all under this launch
  path — they are never executed.) The parse path itself moved to
  Subprocess/CreateProcessW back in 1.12.0; this covers the install path.
- "Cannot invoke java" no longer happens when Java is installed but not
  where the plugin looks. `java` resolution used to be two drifting copies
  of the same PATH search, each with three hard-coded Windows paths
  (`...\Eclipse Adoptium\jdk-17`, `jdk-11`) that never match a real Temurin
  install — the MSI and winget layouts always carry the patch version
  (`jdk-17.0.20.1-hotspot`). It now lives in one shared module
  (`src/core/pdf/javaLocator.ts`) that reads `JAVA_HOME` first, then
  enumerates the real install locations (Eclipse Adoptium / Java / Microsoft
  / Amazon Corretto / Zulu versioned directories, Android Studio's bundled
  `jbr`, `/Library/Java/JavaVirtualMachines/*.jdk` on macOS, Homebrew
  `openjdk@N` for both Apple Silicon and Intel prefixes), and only then
  falls back to PATH. A `JAVA_HOME` that points at a missing directory is
  skipped quietly instead of poisoning the result.
- macOS: `/usr/bin/java` is a system stub that exists and is executable even
  with no JDK installed, and the old resolver handed it out as if it were a
  working runtime — the user then got a cryptic "No Java runtime present"
  from a parse that could never succeed. The stub is now the last candidate,
  after every real install location.
- The "no java found" error is now a localized, actionable message naming
  both options (install a JDK, or let the plugin install its own portable
  JRE from the settings pane) instead of an English hard-coded string or a
  raw `spawn java ENOENT`.
- Mainland China no longer pays a 10-second Google timeout per paragraph.
  The default engine (Google free endpoint) falls back to the keyless Bing
  web endpoint when Google fails — but that fallback used to fire per
  request, so a 50-paragraph paper waited 50 × 10s before the same Bing
  endpoint that answers in under a second. The failure is now sticky for
  the session: after the first failure, later paragraphs go straight to
  Bing. This is reactive (an observed failure), never predictive — it does
  not guess where the user is, the same stance as region's "auto infers
  nothing" — and a Zotero restart probes Google again, so a recovered
  outage is picked up. Measured: translate.googleapis.com times out
  completely from a mainland connection while www.bing.com answers in
  0.45s.
- The readiness error for an unconfigured AI engine no longer says "missing
  custom endpoint URL" — the message was shared with the custom engine and
  pointed users who picked AI at a setting they never chose. The AI engine
  now has its own message, and the not-ready dialog names the exact settings
  location instead of a vague "complete it in the settings".

### Changed

- `JavaRuntimeManager` and `OpenDataLoaderPdfClient` share one java
  resolution implementation; the duplicated PATH searches are gone.

## [1.12.2] - 2026-10-23

### Fixed

- Native library item context-menu entries no longer lose their text or
  disappear alongside Z-Transplit's submenu. The plugin used to insert its
  「Z-Transplit」submenu and separator at the TOP of the `zotero-itemmenu`
  popup, but Zotero's `buildItemContextMenu` addresses its native entries
  positionally (`menu.childNodes[i]`, identical on Zotero 7.0.15 and 10) to
  rewrite labels, rewrite `oncommand`, toggle Fluent `data-l10n-id`
  bindings, and run its hide/show loop. The two inserted nodes shifted every
  index by two: label writes landed on neighbouring items ("Remove from
  Collection" onto "Add to Collection"), `data-l10n-id` was stripped from
  the wrong node (its label lost for good), entries that should appear
  stayed hidden, and the plugin's own submenu at index 0 had "Show in
  Library" written onto it — the native-label corruption previously worked
  around by re-asserting the label on every popupshowing. The submenu and
  separator are now APPENDED to the end of the popup (separator first):
  native entries keep positions 0-28 and every positional write resolves
  correctly, while the injected nodes sit past the last positional index
  and are never touched by the host. The label re-assertion stays as free
  insurance.

## [1.12.1] - 2026-10-22

### Fixed

- The bilingual reading entries (「上下翻译」/「仅译文」) no longer crash
  Zotero. The interleave view's geometry poll ran on a timer registered on
  the SDT iframe's content window with a chrome-privileged callback; on
  Zotero 10.0.6 that combination aborted xul.dll (exception 0x80000003)
  50-70 seconds after every bilingual session start — 100% reproducible on
  the real-machine harness, absent without the flow. The poll timer now
  lives on the chrome main window, and the queue stops itself once the SDT
  view is torn down (reader tab closed) instead of spinning on dead nodes.
- The item-tree bilingual entries no longer fail silently. Starting a
  session now waits (up to 10 s) for the freshly opened reader to expose its
  SDT entry points — previously a slow reader open raced the session start
  and the flow gave up invisibly, leaving just the plain PDF reader. The
  library menu items now also show progress while preparing, a completion
  line, and the document-structure disclosure / error text on failure
  instead of an unhandled rejection; the reader-menu entries resolve the
  current item through the selected tab like every other flow.

## [1.12.0] - 2026-10-22

### Fixed

- Windows: PDF filenames or directory names containing non-ASCII characters
  (Chinese, Japanese, Korean, Cyrillic, etc.) no longer cause "Process failed
  to launch" errors during split-screen translation. The Windows process
  launcher now uses Zotero's `Subprocess.sys.mjs` (backed by `CreateProcessW`)
  to start Java directly with a raw Unicode argv, instead of writing a UTF-8
  `.bat` file that a CP936/CP932 console code page would mis-decode. The JVM
  is additionally pinned to UTF-8 stdio (`-Dfile.encoding=UTF-8`,
  `-Dstdout.encoding=UTF-8`, `-Dstderr.encoding=UTF-8`), and non-zero exits
  now surface the real exit code plus captured stdout/stderr instead of a
  generic launch-failure message.

## [1.11.0] - 2026-10-16

### Changed

- Word cards now work for any target language, not just Chinese/English: the
  translate pane's default lookup language follows the「目标语言」preference
  (then Zotero's UI locale, then zh-CN) — the same chain the bilingual control,
  the split view and the PDF pipeline already used, so a French/Japanese/Russian
  UI user gets card senses and example translations in their own language
  (model-engine cards; MT简卡 when no AI endpoint is configured). Word read-aloud
  maps the word's own script to a matching voice (kana→ja, hangul→ko, Han→zh,
  Cyrillic→ru, Greek→el, Arabic→ar, Devanagari→hi, Thai→th, Hebrew→he, Latin→en
  fallback) instead of the previous binary Chinese/English choice. The language
  name table feeding the dictionary prompt grew from 9 to ~80 locales with a
  primary-subtag fallback ("pt-BR" → Portuguese), and the all-layers-failed
  error no longer names Youdao, which never participates for non-Chinese
  targets.

## [1.10.0] - 2026-10-15

### Added

- The word-cards book (「生词本」) is now reachable from the main window's
  Tools menu: a new「生词本」/ "Word Cards" entry (`tools-wordcards` Fluent
  key) opens the standalone word-cards tab, which now carries the wordcards
  glyph in the tab bar (`data.icon` was an empty placeholder before). The
  translate pane's recent-words strip becomes the per-item view: when the pane
  is bound to an item it lists only cards whose latest lookup came from that
  item (new `recentWordCardsForItem` store query); without an item it keeps
  the global recents. Note the store keeps only the most recent source per
  card, so a word looked up in several papers surfaces only under the latest
  one.
- Translated PDF attachments are now unmistakable: the disk file is named
  `Translated_<original>.pdf` (via `importFromFile`'s `fileBaseName` —
  previously Zotero's default naming gave both PDFs the parent item's name),
  the attachment title carries the source base name
  (`Translated (zh-CN) · <original name>`, still matching the
  `^(译文|Translated)\s*\(` recognition regex so dedup and split-reuse are
  unaffected), and a「译文」/ "Translated" tag (`translated-tag` Fluent key)
  marks the attachment.
- Menu entries that reflect a live state now carry Zotero's native checkbox
  checkmark, computed fresh on every right-click (the menu is rebuilt per
  open). In the reader menu both split entries checkmark while the current
  tab is a split comparison (either entry produces the same view — the
  "no translation" entry also lands the latest translation on the right pane
  when one exists — so the checkmark means "this tab IS a split comparison"),
  and exactly one bilingual entry checkmark while the session runs on this
  item. The library item menu's entries are checkbox-typed too: the bilingual
  entries checkmark while the session runs on the selected PDF, the split
  entry while a split tab shows it. Backing queries are new exports:
  `getActiveBilingualModeForItem` (bilingualLauncher) and
  `findSplitTabForItem` (splitViewCleanup).

### Changed

- Every reader context-menu entry (translate + split via the OpenDataLoader
  pipeline, the conditional "Cancel translation in progress", the manual
  split-screen comparison, and the two bilingual reading entries) now lives in
  a single「Z-Transplit」submenu instead of five flat items that mixed with
  other plugins' entries. The submenu is one appended item carrying a `groups`
  array; verified against Zotero 7.0.15 and 10 (10.0.6 omni.ja) that the host
  renderer builds a nested menu from `groups` and that its hard validation
  rejects top-level `icon`/`slider` only, so the submenu is safe on both host
  versions. A new `splitview-menu-root` Fluent key ("Z-Transplit") was added
  to both locales; the three per-feature menu registrations were merged into
  one (`registerReaderContextMenu` / `unregisterReaderContextMenu`).
- Context-menu labels shortened (both locales, same concept = same name across
  the reader and library menus): 分屏对照（不翻译）→「分屏阅读」("Split-screen
  reading"), 翻译并分屏打开 / 翻译并分屏对照 →「分屏翻译」("Split-screen
  translation"), 上下对照双语阅读 →「上下翻译」("Interlinear translation"),
  仅译文双语阅读 →「仅译文」("Translation only"). The real-machine probe's
  label filters were updated to the new wording.

## [1.9.0] - 2026-10-13

### Changed

- The bilingual control's semantics are unambiguous at the color level: red
  (#b5343a) now means only "session active" on the toggle, while the current
  presentation mode (上下对照 / 仅译文) is highlighted with a neutral pressed
  style (fill + underline indicator) instead of the brand red.
- The bilingual toggle's label is fixed ("双语阅读" / "Bilingual reading") and
  the session state is expressed by a pressed state (`aria-pressed` attribute)
  instead of swapping the label between "双语对照" and "退出双语"; the now
  unused `bilingual-exit` Fluent key was removed from both locales.
- The mode buttons no longer render dimmed when no session runs. They have
  always been operable outside a session (click = start a session in that
  mode), so the 50% opacity — visual language for "disabled" — contradicted
  the behavior; the buttons now look the same in both states.

### Fixed

- The reader translate pane's source and result areas keep a minimum height
  (`min-height: 4em`), and the result area renders a persistent placeholder
  box ("翻译结果将显示在这里" / "Translation will appear here.") in the idle
  state instead of disappearing entirely. The pane no longer collapses to a
  sliver or jumps vertically as the selection and translation state change.

## [1.8.1] - 2026-10-12

### Added

- The bilingual progress line now surfaces engine failures instead of hiding
  them: when paragraphs fail, it switches to "N/M paragraphs translated, K
  failed: ⟨reason⟩ (click a failed paragraph to retry)", carrying the most
  recent engine error (network unreachable, HTTP status, rate limit) captured
  from the translation chain. Previously a dead engine left every block at
  "Translating…" with only a bare count in the sidebar, and nothing explained
  why.

### Changed

- Split-view page sync is snappier and stops echo-induced jumps: the mirror
  guard that swallows the echo of our own scroll write widens from a
  same-tick clear to 50 ms (pdf.js can re-anchor scrollTop a few ms after the
  write), the post-zoom settle window shrinks from 350 ms to 200 ms, and the
  resizer resume delay shrinks from 200 ms to 100 ms.
- The bilingual control's buttons are visually unambiguous: the toggle wears
  its red active state only while a session is live, and the mode buttons
  (上下对照 / 仅译文) render dimmed with no highlight when no session runs —
  exiting a session clears the mode highlight instead of resetting it to the
  stored default, so the highlight only ever reflects the live presentation.
- The translate pane gives its result more room and clearer contrast: the
  source box grows from 11 em to 16 em and the translation box from 16 em to
  24 em, and both gain a left accent border (gray for source, blue for the
  translation) over a tinted background.
- Scroll-trigger injection failures in the split view now log which pane
  failed, so a side that silently fell back to the 400 ms backstop poll is
  diagnosable from the debug output.

### Fixed

- Read-aloud control buttons (pause / previous / next / stop) were always
  visible, even with playback stopped: the button class's
  `display: inline-flex` overrode the user-agent rule behind the `hidden`
  attribute. An explicit `[hidden] { display: none }` rule restores the
  attribute's meaning (found in on-device testing).
- Selection auto-refresh in the translate pane: clearing the selection now
  drops the stale source text and translation instead of keeping them on
  screen, and a 1-second polling backstop catches selection changes the
  reader's popup event can miss (keyboard selection, certain builds). The
  handler early-returns while the text is unchanged, so the poll idles in
  practice.

## [1.8.0] - 2026-10-11

### Added

- Selection translation now flows through the same persistent paragraph cache
  as the PDF pipeline and the bilingual view. Previously the selection path
  only had the session-scoped in-memory LRU, so a paragraph you translated by
  selecting it was re-translated by every later run; now an exact-text hit
  answers from cache without a network call, and fresh selection results are
  stored back under the shared key space (engine identity + auto-detected
  source + target language), where the document pipelines and the bilingual
  view pick them up. Dictionary-card word lookups stay ephemeral.
- Translation-only mode gains a click-to-peek interaction: clicking a
  translated paragraph temporarily reveals the original block right above it;
  clicking the same block again (or another block, or the empty page) hides it
  again. The peek is cleared on mode switches and on session exit, leaves the
  original content untouched, and is suppressed while a text selection is
  being dragged inside a block so copying translations keeps working. The
  interleaved mode stays free of click behavior.

### Changed

- The bilingual mode buttons (上下对照 / 仅译文) are no longer disabled while
  no session is live. Clicking one now starts the session directly in that
  mode instead of requiring the "enable bilingual first, then pick a mode"
  two-step, and an explicit click is remembered as the value of
  `reader.bilingual.defaultMode`, so the next session starts in the mode last
  used (previously the preference was read but never written). Leaving a
  session resets the mode highlight to that remembered default rather than a
  hardcoded interleaved. Clicking the bilingual toggle now shows the
  "preparing the document structure" status immediately, closing the silent
  gap during reader resolution that could last a few seconds.

## [1.7.2] - 2026-10-10

### Changed

- The plugin icon family adopts the 文/A swap motif that the sidebar and
  item-panel icons already use. The manifest icon (ztransplit-any.svg), the
  README light/dark variants, and the brand logo (logo.svg) replace the
  T-in-a-disc mark with the same diagonal 文/A pair and crimson swap
  arrows: the ink disc stays as the backdrop (the manifest icon must keep
  explicit colors that read on both light and dark hosts), the white strokes
  carry the two languages, and the crimson arrows carry the translation
  act. Icon geometry is the sidebar motif scaled 0.58 about the disc center
  with strokes held at 6 for legibility at 24 px.

### Fixed

- The parse-component download ("Download / repair…" for the OpenDataLoader
  jar) failed on every source in a real host. Mirror probing and the full
  22.5 MB wheel download succeeded; the failure came at the unpack step,
  because Gecko's `nsIZipReader` has no `getEntries()` — entry enumeration
  only offers `findEntries(pattern)`. Every source was discarded with
  "zipReader.getEntries is not a function" and the pane reported a download
  failure. Zip consumers now enumerate with `findEntries("*")` and unpack
  with `nsIZipReader.extract` into a staging file that is SHA-256-verified
  before it atomically replaces the target (extracted files are chmod'd
  back to normal so a later overwrite or cleanup cannot fail on a read-only
  bit). The packed-XPI extraction and the provenance readers share the same
  treatment, and the stream path via a single-argument `readArrayBuffer` —
  a form this host never supported — is gone. Verified end-to-end on a real
  Zotero 10: check reports the component missing, download/repair lands a
  verified 24,102,188-byte jar in the data directory, and a re-check
  reports ready.

## [1.7.1] - 2026-10-09

### Changed

- The plugin now declares Zotero 10 as its support window. The manifest's
  strict_min_version is raised from 7.0 to 10.0 (strict_max_version stays
  10.*), and the update manifests carry the same bound, so the updater on
  Zotero 7–9 keeps those installs on 1.7.0. Introductions were repositioned
  accordingly: the package description, both READMEs (badge, lead paragraph,
  and the note that described the Zotero 7 fallback for the interleaved /
  translation-only modes), and the reader's selection-unsupported message
  that told users to upgrade to Zotero 7 now say Zotero 10. The runtime
  capability probes are unchanged — features still degrade by detected
  capability, not by version.

## [1.7.0] - 2026-10-09

### Added

- Manual repair entry for the OpenDataLoader parsing component. The
  preferences pane's "OpenDataLoader parsing options" section gains a
  component row with "Check status" and "Download / repair…" buttons (plus a
  status line), mirroring the Java runtime section. The status check is
  read-only: it resolves the install root exactly like a real parse and
  reports the component as landed in the data directory or bundled with the
  plugin, with the version from the shipped PROVENANCE file. "Download /
  repair…" clears the session's download-failure latch and re-runs jar
  provisioning — a healthy landed copy returns immediately, a missing or
  hash-mismatched copy is re-extracted from a full build or re-downloaded
  from the mirrors with the progress window on the Zotero main window; on
  failure the status line shows the download error detail instead of the
  generic missing-component advice. This is the manual retry path for slim
  builds whose first-parse download failed (weak network, mirror outage) and
  never retries on its own within a session. The pane surfaces it through
  `Zotero.ZTransplit.odlJar` (`getStatus` / `install`), next to the existing
  `java` API.

### Fixed

- Flaky mirror-ranking unit test: the fake mirrors' probe delays (5ms vs
  20ms) could reorder under full-suite load because of timer granularity on
  Windows; the gaps are widened to 150/300ms so the intended fastest mirror
  always wins.

## [1.6.0] - 2026-10-09

### Added

- Word card read-aloud. The word-card tab's detail area gains a "Read aloud"
  button (speaks the word with a system voice) and a "Read examples" button
  (reads the example sentences' source text in display order — the
  translation is not read; the button only appears on cards that have
  examples). It reuses the reading view's read-aloud infrastructure (Web
  Speech API) and the `readAloud.rate` / `readAloud.voice` preferences, and
  picks a Chinese or English voice based on the word's own script (the
  lookup record's target language belongs to the translation side and does
  not represent the word itself). Clicking the same button while playing
  stops playback; clicking the other button switches directly; closing the
  word-card tab stops playback automatically. Neither button is rendered
  when the environment lacks a speech interface.
- On-demand download of the parsing component with mirror racing. The
  default build becomes slim: the XPI no longer bundles the 24 MB
  OpenDataLoader parsing component, shrinking from ~27 MB to ~5 MB. On the
  first parse the plugin downloads the component automatically, keyed by
  the PROVENANCE fingerprint shipped with the package (version and
  SHA-256): all sources are probed concurrently and the full package is
  downloaded from the fastest one; a failing source or a checksum mismatch
  falls through to the next. Sources tested (2026-10, direct connection
  from mainland China): the Aliyun PyPI mirror, the Tsinghua PyPI mirror,
  official PyPI, and the GitHub Release (global fallback). Maven Central
  does not carry the artifact and is not a source. The download shows in a
  progress window; the landed copy is reused after byte-for-byte
  verification, and re-fetched automatically when corrupted or outdated
  after a plugin upgrade. When the download fails, the error says "check
  the network and retry" instead of the misleading "reinstall the plugin".
  Set the environment variable `ZTRANSPLIT_FULL_XPI=1` to build a full
  installer that bundles the component, for distribution to offline
  environments.

### Fixed

- On packaged installs (installing from an XPI file), PDF parsing always
  failed with "The OpenDataLoader parsing component is missing (jar file
  not found). Please reinstall the plugin." The cause: Zotero keeps the
  plugin packaged as an .xpi (a zip archive), so the bundled jar sits
  inside the archive while `java -jar` needs a real file on disk, and
  every disk candidate in the old lookup missed. The suggested reinstall
  could not fix it either, since a reinstall is still a packaged install.
  `getJarPath` now falls back to extracting `core/pdf/lib/*.jar` with the
  platform's `nsIZipReader` into {data directory}/ztransplit/lib/, and
  verifying byte-for-byte against the SHA-256 declared in the packaged
  PROVENANCE*.json before returning it; a landed copy is reused after hash
  verification, and re-extracted automatically when corrupted or outdated
  after an upgrade. Extraction lands through a staging file rename, so an
  interruption never leaves a half-written file. The fallback also covers
  the second bundled component, ztransplit-region-text-remover.jar.
- The config-directory scan no longer mistakes a `<plugin id>.xpi` file for
  an unpacked plugin directory (the old code assembled impossible paths
  such as `….xpi\core\pdf\lib\…`).
- Error messages now tell two component failures apart: a genuinely missing
  file still suggests reinstalling; a file that exists but Java cannot
  access (antivirus quarantine, permissions, an invalid path) gets the new
  "odl-error-jar-unreadable" wording that points to the quarantine and
  permissions. java.lang.* stack traces that merely mention "jar" are no
  longer misreported as "component missing". Also added the FTL key
  `err-jar-load`, which the code referenced but never defined (old builds
  displayed the raw key name on that branch).
- The reader translate pane could read a stale selection. After selecting a
  long sentence or paragraph, the pane might still see the previous
  single-word selection: both auto-translate and "Refresh selection" looked
  the old word up again — no "translating" indicator appeared, no error was
  raised, the sentence translation was never started, and the previous word
  card was shown again. The selection text carried by the popup event (the
  text the user sees in the popup) now takes priority over re-reading
  `_selectionRanges`; when the two disagree, the popup wins and a debug
  line is logged; popup text left over after clearing the selection on
  blank space no longer revives the cleared selection. Also hardened: a
  pane whose host window has closed no longer responds to reader events.

## [1.5.0] - 2026-10-09

### Added

- Live selection sync in the reader translate pane. Zotero's official
  "renderTextSelectionPopup" reader event (one shared listener per process,
  fanned out to panes by item identity) re-reads the selection about 250 ms
  after the user completes a selection, so the pane follows the mouse without
  a manual "Refresh selection" click. A re-fire for an unchanged selection is
  a no-op — no duplicate requests, no copy-state resets.
- An "Auto translate" checkbox in the pane's language bar, bound to the
  existing `translate.auto` preference. Turning it on translates the pending
  selection immediately; combined with live sync, a selection produces a
  translation with zero clicks.
- Every bilingual / read-aloud control is now a button. The presentation mode
  (interleave / translation-only) moved from a dropdown to a
  pair of buttons whose active highlight is synced with the session's actual
  mode; the bilingual toggle, mode buttons, and read-aloud buttons share one
  style, with active states in the brand crimson `#b5343a` — same family as
  the pane's primary action and the word-card chips.
- Brand-colored reader-pane icons. The translate section's header and sidenav
  icons adopt a hanzi/A swap motif in the logo's palette (ink = source, crimson =
  translation), replacing the single-color outline glyphs. Zotero switches
  between light and dark variants via `registerSection`'s `darkIcon`, so the
  icons no longer rely on `currentColor`. The QA S7 rule accepts an
  explicitly colored UI icon when a paired `-dark.svg` companion exists.
- A Java runtime install/repair entry point in the settings pane (PDF
  split-screen translation → Java runtime): a status line shows the detected
  state (plugin-managed portable runtime with version, system Java, or not
  found), and "Install / repair…" runs the same progress-window install as
  the missing-Java dialog — reachable at any time, without having to fail a
  translation first. The pane talks to the plugin main bundle through a new
  `Zotero.ZTransplit.java` surface (`getStatus` / `install`); when the bundle
  is not loaded the pane says so instead of failing silently.

### Fixed

- The reader translate pane no longer collapses when the sidebar is dragged
  narrow. The pane (and the bilingual control bar) keep a readable minimum
  width (~248 px); below that the item pane's scroll container shows a
  horizontal scrollbar instead of squeezing the right-hand controls out of
  view, and the language bar wraps.
- The Word Cards tab now fills its container and no longer reflows when a
  card is selected. The tab root is a child of Zotero's `<tab-content>`, a
  flex-row XUL element, so as a plain flex item it was content-sized — on a
  2560 px window the page measured ~1030 px and hugged the left edge, and
  every tile click re-measured the (different) detail content and resized the
  whole page. The root now takes `flex: 1 1 auto; width: 100%`, and selecting
  a card only toggles the tiles' highlight and rebuilds the detail column —
  the grid keeps its DOM, so focus and scroll position survive the click
  (verified on a real Zotero 10.0.3: root 1032→2560 px on open, unchanged on
  selection).
- Opening the Word Cards tab recovers from a failed `Zotero_Tabs.add()`.
  Zotero's add() appends the container and registers the tab before it
  selects it, so anything throwing in between (its own `_update` icon read or
  another plugin's tab observer) left the tab registered but unselected —
  the first click appeared dead and only the second one got in. The open
  path now resolves the container by id and selects the tab itself whenever
  add() did not complete, so a single click always lands on the page.

- The "missing Java → offer install" classification no longer misses real
  failures. The two pipeline catch sites now consult the structured
  `PdfParseError.reason` first (`isJavaMissingCause`) instead of regex-matching
  the message text, and the signature table adds the shells such errors
  actually arrive in: the health-preflight shell ("Java 不可用：…" /
  "Java unavailable: …"), the `java -version failed` fallback, and the zh-CN
  too-old wording ("…需要 Java 11+"). Previously a failed install that left a
  broken managed runtime could route every later attempt to a generic error —
  the install dialog never reappeared and no manual entry point existed.

## [1.4.0] - 2026-10-04

### Added

- Interruption-safe managed JRE installation. When the plugin downloads its
  bundled Temurin JRE for PDF parsing:
  - The downloaded archive is verified against the official Adoptium SHA-256
    checksum and cached. A retry after a failed or interrupted install reuses
    the verified archive and skips the ~45 MB download entirely.
  - Extraction runs in a staging directory and must pass a `java -version`
    probe before being atomically moved into place, so a process killed
    mid-extract can never leave a half-written runtime that is later served
    as valid.
  - A cached but broken managed JRE is detected by probe at three entry
    points (`downloadJRE`, `getJavaStatus`, `checkHealth`), discarded
    automatically, and on the parse path the system Java is used as an
    immediate fallback (self-healing).
  - Retries while offline reuse the locally recorded checksum when the
    Adoptium metadata API is unreachable; a new upstream patch release
    invalidates the cached archive automatically.
  - A checksum mismatch on download now fails fast with a clear error and
    discards the archive instead of extracting corrupt data.
- Managed JRE discovery also understands the macOS bundle layout
  (`jdk-*/Contents/Home/bin/java`).
- A unit test suite for the installer (8 scenarios) drives the real
  `JavaRuntimeManager` against a faked host boundary (in-memory file system,
  fake `nsIProcess` dispatch, fake HTTP) — covering fresh install, interrupted
  extraction with download-skip on retry, checksum mismatch, upstream patch
  refresh, offline reuse, self-healing, status fallback, and the macOS layout.

### Fixed

- A truncated JRE extraction (for example Zotero killed while unpacking) no
  longer poisons every later parse with cryptic JVM errors: the broken
  runtime is discarded and reinstalled on the next attempt.

### Changed

- License corrected from MIT to AGPL-3.0-only, matching Zotero itself.
  `LICENSE` now carries the full AGPL-3.0 text; package metadata, README
  badges, and the bundled JAR provenance manifests are updated accordingly.

## [1.3.0] - 2026-09-30

### Added

- Sibling-repo feedback round: the Bing web translation engine is directly
  selectable, with rate-limit backoff plus network-zone routing and guard
  mechanisms.

## [1.2.0] - 2026-09-30

### Added

- Original-text removal: translated paragraphs are genuinely deleted from
  the page content stream (replacing the white-mask approach); text inside
  image regions is excluded from translation as a whole.
- Real-machine QA rig expansion (probe commands, screenshot scripts, reading
  fixtures) and refreshed Chinese UI screenshots.

### Changed

- Parse errors are classified by HTTP status code with dedicated messages;
  unified dialog helpers; batch-translation progress is throttled by step.

## [1.1.0] - 2026-09-29

### Added

- Word cards: a dictionary lookup card (entry, pronunciation and senses), a
  recent-lookups chip row beneath it, and a word-cards tab reachable from the
  main window's tab bar.
- The AI engine now takes the batched path by default, retries three times
  against the JSON envelope spec, and raises the overall output quota; the
  default prompt gains an explicit domain-translation contract.

### Fixed

- Thinking-style models returning empty translations: the output quota gets a
  2048 floor, and an empty completion retries once with the quota raised to
  16384.
- Findings from the full-feature real-machine test round: the tab data
  contract, IOUtils directory compatibility, and example-sentence marker
  stripping.

### Changed

- Translated attachment titles follow a uniform "Translated" convention
  instead of a language-suffixed display name.

## [1.0.0] - 2026-09-29

### Added

- First public release: the translation and split-screen capabilities ported
  from leadero into a standalone Zotero 7/10 plugin — text translation with
  its engine set, layout-preserving full-text PDF translation with
  split-screen reading, bilingual interleave reading with a translation-only
  mode, sentence-level read-aloud, the Zotero settings pane, and a new logo
  and icon set. Port scope and deviations are documented in
  `docs/port-report.md`.

Releases 1.0.0 and 1.1.0 predate this changelog; their entries were
backfilled on 2026-11-29 from the commit history and the real-machine test
records.

[1.19.0]: https://github.com/Liozhang/z-transplit/compare/v1.18.0...v1.19.0
[1.18.0]: https://github.com/Liozhang/z-transplit/compare/v1.17.0...v1.18.0
[1.17.0]: https://github.com/Liozhang/z-transplit/compare/v1.16.1...v1.17.0
[1.16.1]: https://github.com/Liozhang/z-transplit/compare/v1.16.0...v1.16.1
[1.16.0]: https://github.com/Liozhang/z-transplit/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/Liozhang/z-transplit/compare/v1.14.1...v1.15.0
[1.14.1]: https://github.com/Liozhang/z-transplit/compare/v1.14.0...v1.14.1
[1.14.0]: https://github.com/Liozhang/z-transplit/compare/v1.13.1...v1.14.0
[1.13.1]: https://github.com/Liozhang/z-transplit/compare/v1.13.0...v1.13.1
[1.9.0]: https://github.com/Liozhang/z-transplit/compare/v1.8.1...v1.9.0
[1.8.1]: https://github.com/Liozhang/z-transplit/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/Liozhang/z-transplit/compare/v1.7.2...v1.8.0
[1.7.2]: https://github.com/Liozhang/z-transplit/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/Liozhang/z-transplit/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/Liozhang/z-transplit/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/Liozhang/z-transplit/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/Liozhang/z-transplit/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Liozhang/z-transplit/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Liozhang/z-transplit/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Liozhang/z-transplit/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Liozhang/z-transplit/compare/v1.0.0...v1.1.0
