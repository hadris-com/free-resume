// The editor, the template gallery and saved drafts, driven in a real browser.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { launchBrowser, loadSampleDraft } from "./helpers/browser.mjs";
import { startServer } from "./helpers/server.mjs";

describe("app", { timeout: 120000 }, () => {
  let server;
  let browser;
  let page;

  before(async () => {
    server = await startServer();
    browser = await launchBrowser();
    page = browser.page;
    await page.setViewport(1440, 900);
    await page.open(server.url);
  });

  after(async () => {
    await browser?.close();
    await server?.close();
  });

  const templateIds = () =>
    page.evaluate("[...document.querySelectorAll('#template-select-menu [role=option]')].map((option) => option.dataset.value)");

  test("a blank resume shows the first-run card, and its Sample button fills the editor", async () => {
    assert.equal(await page.evaluate("getComputedStyle(document.getElementById('first-run')).display !== 'none'"), true);
    await page.click("document.querySelector('#first-run button')");
    assert.equal(await page.evaluate("document.querySelector('[data-profile=name]').value"), "Lena Hoffmann");
    assert.equal(await page.evaluate("getComputedStyle(document.getElementById('first-run')).display"), "none");
  });

  test("typing in the editor reaches the preview", async () => {
    await page.click("document.querySelector('textarea[data-field=summary]')");
    await page.evaluate("(() => { const t = document.querySelector('textarea[data-field=summary]'); t.setSelectionRange(t.value.length, t.value.length); })()");
    await page.send("Input.insertText", { text: " Typed by the test suite." });
    await page.waitFor("document.getElementById('resume-preview').textContent.includes('Typed by the test suite.')");
  });

  test("every template in the gallery has a thumbnail and renders", async () => {
    const ids = await templateIds();
    assert.ok(ids.length > 0, "the gallery lists templates");
    assert.equal(new Set(ids).size, ids.length, "template ids are unique");

    const thumbnails = await page.evaluate(`Promise.all(
      [...document.querySelectorAll('#template-select-menu [role=option]')].map(async (option) => {
        const image = option.querySelector('img');
        const src = image && (image.getAttribute('src') || image.dataset.src);
        return { id: option.dataset.value, status: src ? (await fetch(src)).status : 0 };
      })
    )`);
    for (const { id, status } of thumbnails) assert.equal(status, 200, `${id} thumbnail`);

    for (const id of ids) {
      await page.evaluate(`document.querySelector('#template-select-menu [data-value=${id}]').click()`);
      await page.waitFor(`document.getElementById('resume-preview').className.includes('template-${id}')`);
      assert.equal(await page.evaluate(`document.getElementById('template-select').value`), id);
    }
  });

  test("the resume's text size doesn't depend on the window", async () => {
    // The preview scales the whole sheet, while print measures vw against the paper, so a
    // window-relative size would print differently from what the preview shows.
    const sizes = `[...document.querySelectorAll('#resume-preview .paper-sheet:first-child :is(h1, h2, h3, p, li)')]
      .map((element) => getComputedStyle(element).fontSize).join(" ")`;
    for (const id of await templateIds()) {
      await page.evaluate(`document.querySelector('#template-select-menu [data-value=${id}]').click()`);
      await page.waitFor(`document.getElementById('resume-preview').className.includes('template-${id}')`);
      await page.setViewport(1920, 1080);
      const wide = await page.evaluate(sizes);
      await page.setViewport(800, 900);
      const narrow = await page.evaluate(sizes);
      await page.setViewport(1440, 900);
      assert.equal(wide, narrow, `${id} font sizes`);
    }
  });

  test("removing a skill can be undone", async () => {
    const skills = "document.querySelectorAll('#skills-list .skill-item').length";
    const before = await page.evaluate(skills);
    await page.click("document.querySelector('[data-action=remove-skill]')");
    assert.equal(await page.evaluate(skills), before - 1);
    await page.click("document.querySelector('.notice-action')");
    assert.equal(await page.evaluate(skills), before);
  });

  test("the resume is tagged with the CV's language, on screen and in the PDF", async () => {
    await page.click("document.querySelector('[data-cv-lang=de]')");
    assert.equal(await page.evaluate("document.getElementById('resume-preview').lang"), "de");
    assert.equal(await page.evaluate("document.documentElement.lang"), "en", "the interface stays in English");

    await page.evaluate("window.print = () => { window.printedLang = document.documentElement.lang; }");
    await page.click("document.getElementById('pdf-btn')");
    assert.equal(await page.evaluate("window.printedLang"), "de");
    assert.equal(await page.evaluate("document.documentElement.lang"), "en");

    await page.click("document.querySelector('[data-cv-lang=en]')");
    assert.equal(await page.evaluate("document.getElementById('resume-preview').lang"), "en");
  });

  for (const retired of ["noir", "slate"]) {
    test(`a draft saved with the retired "${retired}" template opens as Berlin`, async () => {
      const name = `Retired ${retired}`;
      await loadSampleDraft(page, { template: retired, profile: { name, title: "Designer" } });
      assert.match(await page.evaluate("document.getElementById('resume-preview').className"), /template-berlin/);
      assert.equal(await page.evaluate("document.getElementById('template-select').value"), "berlin");
      assert.ok(await page.evaluate(`document.getElementById('resume-preview').textContent.includes(${JSON.stringify(name)})`));
      await page.waitFor("JSON.parse(localStorage.getItem('free-resume:draft')).data.template === 'berlin'");
    });
  }

  test("a collapsed editor section stays collapsed after a reload", async () => {
    await loadSampleDraft(page);
    const section = "document.querySelector('.panel-section[data-section=summary]')";
    const toggle = `${section}.querySelector('.section-toggle')`;
    assert.equal(await page.evaluate(`${section}.classList.contains('is-collapsed')`), false);

    await page.click(toggle);
    await page.waitFor("JSON.parse(localStorage.getItem('free-resume:draft')).data.collapsedSections.summary === true");
    await page.reload();
    assert.equal(await page.evaluate(`${section}.classList.contains('is-collapsed')`), true);
    assert.equal(await page.evaluate(`${toggle}.getAttribute('aria-expanded')`), "false");

    await page.click(toggle);
    await page.waitFor("JSON.parse(localStorage.getItem('free-resume:draft')).data.collapsedSections.summary === false");
    await page.reload();
    assert.equal(await page.evaluate(`${section}.classList.contains('is-collapsed')`), false);
  });

  // The sample's first job ends "Present", stored as text in English.
  const previewText = () => page.evaluate("document.getElementById('resume-preview').textContent");
  const setCvLanguage = (lang) => page.click(`document.querySelector('.cv-lang-btn[data-cv-lang=${lang}]')`);

  for (const template of ["berlin", "alpine"]) {
    test(`"Present" follows the CV language in ${template}`, async () => {
      await loadSampleDraft(page, { template });
      const expected = { en: "Present", es: "Actualidad", de: "Heute" };
      for (const [lang, word] of Object.entries(expected)) {
        await setCvLanguage(lang);
        const text = await previewText();
        assert.match(text, new RegExp(`Jan 2022 [–-] ${word}\\b`), `${lang} shows ${word}`);
        for (const other of Object.values(expected).filter((value) => value !== word)) {
          assert.ok(!text.includes(other), `${lang} doesn't show ${other}`);
        }
      }
      await setCvLanguage("en");
    });
  }

  test(`a draft that stored the old Spanish "Actual" still reads as present`, async () => {
    await loadSampleDraft(page, { template: "alpine" });
    await page.evaluate(`(() => {
      const draft = JSON.parse(localStorage.getItem("free-resume:draft"));
      draft.data.experience[0].end = "Actual";
      localStorage.setItem("free-resume:draft", JSON.stringify(draft));
    })()`);
    await page.reload();
    await setCvLanguage("en");
    assert.match(await previewText(), /Jan 2022 – Present\b/);
    assert.equal(await page.evaluate("document.querySelector('[data-list=experience][data-key=end]').disabled"), true);
  });

  test("importing a file keeps the user's theme and interface language, and undo restores everything", async () => {
    await page.evaluate("document.querySelector('.lang-btn[data-lang=es]').click()");
    await page.evaluate("document.getElementById('theme-toggle').click()");
    const isDark = "document.body.classList.contains('theme-dark')";
    const name = "document.querySelector('[data-profile=name]').value";
    const cvLang = "document.querySelector('.cv-lang-btn.active').dataset.cvLang";
    assert.equal(await page.evaluate(isDark), true);
    assert.equal(await page.evaluate("document.documentElement.lang"), "es");
    const nameBefore = await page.evaluate(name);
    const cvLangBefore = await page.evaluate(cvLang);

    // A file written elsewhere, like the MCP server's, carries its own theme and interface language.
    await page.evaluate(`(() => {
      const payload = JSON.parse(localStorage.getItem('free-resume:draft'));
      Object.assign(payload.data, { theme: "light", uiLang: "en", cvLang: "de" });
      payload.data.profile.name = "Imported Person";
      const transfer = new DataTransfer();
      transfer.items.add(new File([JSON.stringify(payload)], "resume.json", { type: "application/json" }));
      const input = document.getElementById('raw-file-input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`${name} === "Imported Person"`);
    assert.equal(await page.evaluate(isDark), true, "theme kept");
    assert.equal(await page.evaluate("document.documentElement.lang"), "es", "interface language kept");
    assert.equal(await page.evaluate(cvLang), "de", "resume language imported");

    await page.click("document.querySelector('.notice-action')");
    assert.equal(await page.evaluate(name), nameBefore);
    assert.equal(await page.evaluate(cvLang), cvLangBefore);
    assert.equal(await page.evaluate(isDark), true);
    assert.equal(await page.evaluate("document.documentElement.lang"), "es");

    // The user's own saved draft still brings back their theme and language on the next visit.
    await page.waitFor("JSON.parse(localStorage.getItem('free-resume:draft')).data.theme === 'dark'");
    await page.reload();
    assert.equal(await page.evaluate(isDark), true);
    assert.equal(await page.evaluate("document.documentElement.lang"), "es");

    await page.evaluate("document.querySelector('.lang-btn[data-lang=en]').click()");
    await page.evaluate("document.getElementById('theme-toggle').click()");
    assert.equal(await page.evaluate(isDark), false);
  });

  test("file names keep accented letters as their plain Latin letters", async () => {
    const names = ["José Peña", "María Núñez-Ibáñez", "Jürgen Weiß", "Zoë Østergård", "Łukasz Œuvre", "山田太郎", ""];
    const slugs = await page.evaluate(
      `import("/js/utils.js").then(({ toFilenameSlug }) => ${JSON.stringify(names)}.map(toFilenameSlug))`
    );
    assert.deepEqual(slugs, ["jose-pena", "maria-nunez-ibanez", "jurgen-weiss", "zoe-ostergard", "lukasz-oeuvre", "", ""]);
  });

  test("the privacy dialog stores nothing when it closes, and its GitHub link follows the language", async () => {
    const keys = "Object.keys(localStorage).sort().join(',')";
    const before = await page.evaluate(keys);
    await page.click("document.getElementById('privacy-btn')");
    assert.equal(await page.evaluate("document.getElementById('privacy-modal').open"), true);

    const link = "document.querySelector('#privacy-modal a[href=\"https://github.com/hadris-com/free-resume/issues\"]')";
    assert.equal(await page.evaluate(`${link}.rel`), "noopener noreferrer");
    assert.equal(await page.evaluate(`${link}.textContent`), "Open an issue on GitHub");
    await page.evaluate("document.querySelector('.lang-btn[data-lang=de]').click()");
    assert.equal(await page.evaluate(`${link}.textContent`), "Issue auf GitHub erstellen");
    await page.evaluate("document.querySelector('.lang-btn[data-lang=en]').click()");

    await page.click("document.getElementById('privacy-close-btn')");
    assert.equal(await page.evaluate("document.getElementById('privacy-modal').open"), false);
    assert.equal(await page.evaluate(keys), before);
    assert.equal(await page.evaluate("localStorage.getItem('free-resume:privacy-ack')"), null);
  });

  test("the editor and preview panels' accessible names follow the interface language", async () => {
    const labels = "['.editor-panel', '.preview-panel'].map((s) => document.querySelector(s).getAttribute('aria-label'))";
    const switchTo = (lang) => page.click(`document.querySelector('.lang-btn[data-lang=${lang}]')`);
    assert.deepEqual(await page.evaluate(labels), ["Resume editor", "Resume preview"]);
    await switchTo("es");
    assert.deepEqual(await page.evaluate(labels), ["Editor del currículum", "Vista previa del currículum"]);
    await switchTo("de");
    assert.deepEqual(await page.evaluate(labels), ["Lebenslauf-Editor", "Lebenslauf-Vorschau"]);
    await switchTo("en");
    assert.deepEqual(await page.evaluate(labels), ["Resume editor", "Resume preview"]);
  });

  test("no uncaught errors in the page", () => {
    assert.deepEqual(page.errors, []);
  });
});
