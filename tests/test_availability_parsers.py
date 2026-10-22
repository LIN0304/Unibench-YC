"""Availability adapters against retained documents (SPEC §7.6). No network.

Real fixtures: the Anthropic model-deprecations and models-overview Markdown fetched live on
2026-10-22 (tests/fixtures/availability/), and the 2026-09-12 Google, DeepSeek, Tinker and
MiniMax pages already retained under data/pricing/raw/. Pages this container cannot reach are
covered by small SYNTHETIC fixtures in the layout the history batches describe; the first CI run
confirms the real ones, and a mismatch there is a failed source, never a row of misses.
"""

import json
import re
import unittest
from pathlib import Path

from backend import availability as av

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests/fixtures/availability"
RAW = ROOT / "data/pricing/raw"


def document(path):
    return [{"body": Path(path).read_bytes(), "url": str(path)}]


def ctx(source_id="fixture", **extra):
    return {"sourceId": source_id, "platform": av.FIRST_PARTY, "today": "2026-10-22", **extra}


def by_id(observations):
    return {o["apiId"]: o for o in observations}


class AnthropicDeprecationsTests(unittest.TestCase):
    def setUp(self):
        self.docs = document(FIXTURES / "anthropic-model-deprecations-2026-10-22.md")
        self.found = by_id(av.anthropic_md(self.docs, ctx("anthropic-deprecations-md")))

    def test_fixture_is_the_retained_live_document(self):
        meta = json.loads((FIXTURES / "anthropic-model-deprecations-2026-10-22.meta.json").read_text())
        import hashlib
        self.assertEqual(hashlib.sha256(self.docs[0]["body"]).hexdigest(), meta["sha256"])

    def test_retired_row_with_exact_date_and_replacement(self):
        row = self.found["claude-3-haiku-20240307"]
        self.assertEqual((row["status"], row["providerState"]), ("retired", "Retired"))
        self.assertEqual((row["retirementDate"], row["retirementDateKind"]), ("2026-04-20", "exact"))
        self.assertEqual(row["deprecatedAt"], "2026-02-19")
        self.assertEqual(row["replacement"]["apiId"], "claude-haiku-4-5-20251001")
        self.assertIn("| claude-3-haiku-20240307", row["snippet"])
        self.assertLessEqual(len(row["snippet"]), av.SNIPPET_LIMIT)

    def test_not_before_is_never_a_retirement_date(self):
        row = self.found["claude-haiku-4-5-20251001"]
        self.assertEqual(row["status"], "available")
        self.assertEqual((row["retirementDateKind"], row["retirementNotBefore"]), ("not-before", "2026-10-15"))
        self.assertIsNone(row["retirementDate"])

    def test_deprecated_rows_keep_exact_and_announced_dates(self):
        mythos = self.found["claude-mythos-preview"]
        self.assertEqual((mythos["status"], mythos["retirementDateKind"], mythos["deprecatedAt"]), ("deprecated", "tba", "2026-06-09"))
        sonnet = self.found["claude-sonnet-4-5-20250929"]
        self.assertEqual((sonnet["status"], sonnet["retirementDate"], sonnet["retirementDateKind"]), ("deprecated", "2026-11-30", "exact"))
        self.assertEqual(sonnet["replacement"]["apiId"], "claude-sonnet-5-5")

    def test_ids_only_in_the_history_sections_are_read_as_retired(self):
        row = self.found["claude-1.0"]
        self.assertEqual((row["status"], row["retirementDate"], row["deprecatedAt"]), ("retired", "2024-11-06", "2024-09-04"))
        self.assertEqual(row["locator"], "table:Deprecation history")

    def test_no_last_supported_date_is_ever_inferred(self):
        self.assertTrue(all(o["lastSupportedDate"] is None for o in self.found.values()))

    def test_a_changed_layout_raises_instead_of_reporting_nothing(self):
        text = self.docs[0]["body"].decode()
        for mutated in [text.replace("| API model name", "| Model ID"),
                        text.replace("| Retired       |", "| Sunset        |", 1),
                        text.replace("## Model status", "## Models")[:text.index("## Model status")]]:
            with self.subTest(mutation=mutated[:0]), self.assertRaises(av.LayoutError):
                av.anthropic_md([{"body": mutated.encode()}], ctx())


class AnthropicOverviewTests(unittest.TestCase):
    def test_api_id_row_lists_current_ids(self):
        hits = by_id(av.anthropic_overview_md(document(FIXTURES / "anthropic-models-overview-2026-10-22.md"), ctx("anthropic-models-md")))
        self.assertTrue({"claude-fable-5-1", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"} <= set(hits))
        self.assertTrue(all(o["kind"] == "presence" and o["status"] == "available" for o in hits.values()))

    def test_missing_api_id_row_raises(self):
        text = (FIXTURES / "anthropic-models-overview-2026-10-22.md").read_text()
        mutated = text.replace("| Claude API ID", "| Model name").replace("| Claude API alias", "| Model alias")
        with self.assertRaises(av.LayoutError):
            av.anthropic_overview_md([{"body": mutated.encode()}], ctx())


class RetainedSnapshotTests(unittest.TestCase):
    def test_google_pricing_shutdown_sentence(self):
        found = by_id(av.google_shutdown_sentence(document(RAW / "2026-09-12/google-api-pricing.html"), ctx("google-pricing")))
        row = found["gemini-2.5-flash-image"]
        # "will be shut down" is a schedule: the model stays deprecated after the date passes
        # until a deprecations page says it is shut down.
        self.assertEqual((row["status"], row["retirementDate"], row["retirementDateKind"]), ("deprecated", "2026-10-02", "exact"))
        self.assertEqual(row["replacement"]["name"], "Gemini 3.1 Flash Image or Gemini 3.1 Flash Lite Image")
        with self.assertRaises(av.LayoutError):
            av.google_shutdown_sentence([{"body": b"<html><body><p>Pricing</p></body></html>"}], ctx())

    def test_deepseek_pricing_lists_current_ids_and_retired_aliases(self):
        for day in ("2026-09-12", "2026-09-20"):
            with self.subTest(day=day):
                found = av.deepseek_pricing_text(document(RAW / f"{day}/deepseek-api-pricing.html"), ctx("deepseek-pricing"))
                hits = {o["apiId"] for o in found if o["kind"] == "presence"}
                self.assertEqual(hits, {"deepseek-flash", "deepseek-v4-pro"})
                retired = {o["apiId"]: o for o in found if o["kind"] == "lifecycle"}
                self.assertEqual(set(retired), {"deepseek-v4-flash", "deepseek-v4-flash-vision-exp"})
                self.assertTrue(all(o["status"] == "retired" and o["routesTo"] == "DeepSeek-V4.1-Flash" for o in retired.values()))
                # The footnote prints no date, so none is claimed.
                self.assertTrue(all(o["retirementDate"] is None for o in retired.values()))
        html = (RAW / "2026-09-12/deepseek-api-pricing.html").read_text()
        with self.assertRaises(av.LayoutError):
            av.deepseek_pricing_text([{"body": html.replace("MODEL", "NAME").encode()}], ctx())

    def test_tinker_retired_section(self):
        found = av.tinker_retired_html(document(RAW / "2026-09-12/tinker-api-pricing.html"), {**ctx("tinker-retired"), "platform": "tinker"})
        rows = by_id(found)
        self.assertEqual((rows["Kimi-K2.5"]["retirementDate"], rows["Kimi-K2.5"]["status"]), ("2026-07-12", "retired"))
        june = sorted(o["apiId"] for o in found if o["retirementDate"] == "2026-06-12")
        self.assertEqual(len(june), 19)
        self.assertIn("Qwen3-32B", june)
        self.assertTrue(all(o["platform"] == "tinker" for o in found))
        html = (RAW / "2026-09-12/tinker-api-pricing.html").read_text()
        with self.assertRaises(av.LayoutError):
            av.tinker_retired_html([{"body": html.replace(">Retired Models<", ">Former Models<").encode()}], ctx())

    def test_minimax_discontinued_is_deprecated_and_legacy_is_available(self):
        found = by_id(av.minimax_html(document(RAW / "2026-09-12/minimax-api-pricing.html"), ctx("minimax-paygo")))
        self.assertEqual((found["Music-3.0"]["status"], found["Music-3.0"]["providerState"]), ("deprecated", "Discontinued"))
        self.assertEqual((found["MiniMax-M2.5"]["status"], found["MiniMax-M2.5"]["providerState"]), ("available", "Legacy"))
        # A Legacy listing is a sighting, not a statement, so it never overrides a deprecation.
        self.assertEqual((found["MiniMax-M2.5"]["kind"], found["Music-3.0"]["kind"]), ("presence", "lifecycle"))
        # The free music APIs appear only in a notice. The adapter reads no status from that, but
        # printed_ids() sees them, so reconcile() never counts them as missing.
        body = document(RAW / "2026-09-12/minimax-api-pricing.html")
        free = ["Music-3.0-free", "Music-2.6-free", "music-cover-free"]
        self.assertFalse(any(i in found for i in free))
        self.assertEqual(av.printed_ids(body, free + ["Music-9.9-free"]), {av.fold(i) for i in free})
        self.assertTrue(all(o["status"] != "retired" for o in found.values()))
        with self.assertRaises(av.LayoutError):
            av.minimax_html([{"body": b"<html><body><table><tr><th>Model</th></tr></table></body></html>"}], ctx())

    def test_a_dot_version_never_counts_as_printing_the_shorter_id(self):
        # minimax-m2 is a dot-prefix of M2.1, M2.5 and M2.7 on the same page. If the page drops
        # "MiniMax-M2" but keeps the longer ids, minimax-m2 must read as not printed, or its row
        # could never be missed.
        html = (RAW / "2026-09-12/minimax-api-pricing.html").read_text("utf-8", "replace")
        # Written out here rather than taken from av.id_pattern, so the test does not grade itself.
        standalone = re.compile(r"(?<![A-Za-z0-9._-])MiniMax-M2(?![.]?[A-Za-z0-9_-])", re.I)
        self.assertTrue(standalone.search(html))
        dropped = standalone.sub("MiniMax-Old", html)
        self.assertTrue("minimax-m2.5" in dropped.lower() and "minimax-m2.1" in dropped.lower())
        self.assertEqual(av.printed_ids([{"body": dropped.encode()}], ["MiniMax-M2", "MiniMax-M2.5"]),
                         {av.fold("MiniMax-M2.5")})
        self.assertEqual(av.printed_ids([{"body": html.encode()}], ["MiniMax-M2"]), {av.fold("MiniMax-M2")})


class SyntheticLayoutTests(unittest.TestCase):
    def test_tinker_json_lists_ids_and_rejects_other_shapes(self):
        found = av.tinker_json(document(FIXTURES / "synthetic-tinker-models.json"), {**ctx(), "platform": "tinker"})
        self.assertEqual({o["apiId"] for o in found}, {"thinkingmachines/Inkling", "thinkingmachines/Inkling-Small", "Qwen/Qwen3.8-Flash"})
        for body in (b"<html></html>", b"[]", b'[{"name": "x"}]'):
            with self.subTest(body=body), self.assertRaises(av.LayoutError):
                av.tinker_json([{"body": body}], ctx())

    def test_deprecation_tables_read_past_shutdowns_as_retired(self):
        docs = document(FIXTURES / "synthetic-deprecations.html")
        found = by_id(av.google_deprecations_html(docs, ctx("google-deprecations")))
        self.assertEqual((found["gemini-2.0-flash"]["status"], found["gemini-2.0-flash"]["retirementDate"]), ("retired", "2026-06-01"))
        self.assertEqual(found["gemini-2.0-flash"]["replacement"]["apiId"], "gemini-3.5-flash")
        self.assertEqual((found["gemini-2.5-flash-image"]["status"], found["gemini-2.5-flash-image"]["retirementDate"]), ("deprecated", "2026-12-02"))
        self.assertEqual((found["gemini-2.5-pro"]["retirementDateKind"], found["gemini-2.5-pro"]["retirementNotBefore"]), ("not-before", "2027-06-17"))
        self.assertIsNone(found["gemini-2.5-pro"]["retirementDate"])
        openai = by_id(av.openai_deprecations_html(docs, ctx("openai-deprecations")))
        self.assertEqual((openai["gpt-4-32k"]["status"], openai["gpt-4-32k"]["retirementDate"]), ("retired", "2025-06-06"))
        mistral = by_id(av.mistral_lifecycle_html(docs, ctx("mistral-lifecycle")))
        self.assertEqual((mistral["mistral-large-2407"]["deprecatedAt"], mistral["mistral-large-2407"]["retirementDate"]), ("2025-03-01", "2027-01-31"))
        self.assertTrue(all(o["platform"] == "vertex" for o in av.vertex_model_versions_html(
            [{"body": b"<table><tr><th>Model ID</th><th>Release date</th><th>Retirement date</th></tr>"
                      b"<tr><td>code-bison@002</td><td>2023-12-06</td><td>April 9, 2025</td></tr></table>"}], ctx())))

    def test_display_name_words_are_not_ids(self):
        page = (b"<table><tr><th>Model</th><th>Shutdown date</th></tr>"
                b"<tr><td>Gemini 2.0 Flash <code>gemini-2.0-flash</code></td><td>June 1, 2026</td></tr></table>")
        self.assertEqual([o["apiId"] for o in av.google_deprecations_html([{"body": page}], ctx())], ["gemini-2.0-flash"])

    def test_a_page_without_the_table_raises(self):
        for adapter in (av.google_deprecations_html, av.openai_deprecations_html, av.mistral_lifecycle_html,
                        av.qwen_deprecation_html, av.vertex_model_versions_html):
            with self.subTest(adapter=adapter.__name__), self.assertRaises(av.LayoutError):
                adapter([{"body": b"<html><body><div id='app'></div></body></html>"}], ctx())

    def test_xai_release_note_sentences(self):
        found = by_id(av.xai_migration_md(document(FIXTURES / "synthetic-xai-release-notes.md"), ctx("xai-release-notes")))
        self.assertEqual(found["grok-voice-transcribe-1.0"]["retirementDate"], "2026-10-02")
        self.assertEqual(found["grok-voice-transcribe-1.0"]["status"], "deprecated")
        self.assertEqual(found["grok-4-1-fast"]["retirementDate"], "2027-01-15")
        with self.assertRaises(av.LayoutError):
            av.xai_migration_md([{"body": b"# Release notes\n\nNothing here."}], ctx())


class PresenceTests(unittest.TestCase):
    PAGE = b"<html><body><h2 id='models'>Models</h2><p><code>glm-5.3</code> and <code>glm-5.3-flash</code></p></body></html>"

    def test_hits_only_never_retired(self):
        found = av.presence([{"body": self.PAGE}], ctx(mappedApiIds=["glm-5.3", "glm-5.3-flash", "glm-4.5"],
                                                       expectedApiIds=["glm-5.3", "glm-5.3-flash", "glm-4.5"]))
        self.assertEqual(sorted(o["apiId"] for o in found), ["glm-5.3", "glm-5.3-flash"])
        self.assertTrue(all(o["status"] == "available" for o in found))

    def test_an_id_inside_a_longer_id_is_not_a_hit(self):
        found = av.presence([{"body": b"<p>glm-5.3-flash</p>"}], ctx(mappedApiIds=["glm-5.3"]))
        self.assertEqual(found, [])

    def test_a_dot_version_is_not_a_hit_but_a_sentence_end_is(self):
        # gpt-image-1.5 is a longer id, not a printing of gpt-image-1; a full stop is a boundary.
        for page, mapped, expected in [
            (b"<p>Use gpt-image-1.5 for edits.</p>", ["gpt-image-1"], []),
            (b"<p>Use MiniMax-M2.5 now.</p>", ["MiniMax-M2"], []),
            (b"<p>Use MiniMax-M2.5 now.</p>", ["MiniMax-M2", "MiniMax-M2.5"], ["MiniMax-M2.5"]),
            (b"<p>Use MiniMax-M2.</p>", ["MiniMax-M2"], ["MiniMax-M2"]),
            (b"<p>Try gpt-image-1, or gpt-image-1.5.</p>", ["gpt-image-1", "gpt-image-1.5"], ["gpt-image-1", "gpt-image-1.5"]),
        ]:
            with self.subTest(page=page, mapped=mapped):
                found = av.presence([{"body": page}], ctx(mappedApiIds=mapped))
                self.assertEqual(sorted(o["apiId"] for o in found), sorted(expected))

    def test_printed_ids_shares_the_dot_version_boundary(self):
        for page, ids, expected in [
            (b"<p>Use MiniMax-M2.5 now.</p>", ["MiniMax-M2"], set()),
            (b"<p>Use gpt-image-1.5 for edits.</p>", ["gpt-image-1"], set()),
            (b"<p>Use MiniMax-M2.</p>", ["MiniMax-M2"], {"minimax-m2"}),
            (b"<p>MiniMax-M2 and MiniMax-M2.5</p>", ["MiniMax-M2", "MiniMax-M2.5"], {"minimax-m2", "minimax-m2.5"}),
            # The markup is searched too, with the same boundary.
            (b"<a href='/models/gpt-image-1.5'>new</a>", ["gpt-image-1"], set()),
            (b"<a href='/models/gpt-image-1'>old</a>", ["gpt-image-1"], {"gpt-image-1"}),
            # Music-2.5+ is its own MiniMax id, not a printing of Music-2.5.
            (b"<td>Music-2.5+</td>", ["Music-2.5"], set()),
            (b"<td>Music-2.5</td><td>Music-2.5+</td>", ["Music-2.5", "Music-2.5+"], {"music-2.5", "music-2.5+"}),
        ]:
            with self.subTest(page=page, ids=ids):
                self.assertEqual(av.printed_ids([{"body": page}], ids), expected)

    def test_a_client_rendered_shell_is_a_failure_not_misses(self):
        with self.assertRaises(av.LayoutError):
            av.presence([{"body": b"<html><body><div id='root'></div></body></html>"}],
                        ctx(mappedApiIds=["glm-5.3", "glm-5.3-flash"], expectedApiIds=["glm-5.3", "glm-5.3-flash"]))

    def test_a_configured_anchor_must_be_present(self):
        with self.assertRaises(av.LayoutError):
            av.presence([{"body": self.PAGE}], ctx(mappedApiIds=["glm-5.3"], layout={"anchor": "id='pricing'"}))


class TextHelperTests(unittest.TestCase):
    def test_dates(self):
        self.assertEqual(av.parse_date("June 9, 2026"), "2026-06-09")
        self.assertEqual(av.parse_date("Sept 1 2027"), "2027-09-01")
        self.assertEqual(av.parse_date("2026-02-30"), None)
        self.assertEqual(av.parse_date("N/A"), None)

    def test_last_supported_needs_the_phrase(self):
        self.assertEqual(av.last_supported("model-x retires on May 1, 2026.", "model-x"), (None, None))
        found, _ = av.last_supported("The last supported day for model-x is April 30, 2026.", "model-x")
        self.assertEqual(found, "2026-04-30")

    def test_snippets_are_bounded(self):
        self.assertLessEqual(len(av.snippet_of("word " * 200)), av.SNIPPET_LIMIT)

    def test_unknown_adapter_is_a_layout_failure(self):
        with self.assertRaises(av.LayoutError):
            av.run_adapter("no_such_adapter", [{"body": b""}], ctx())


if __name__ == "__main__":
    unittest.main()
