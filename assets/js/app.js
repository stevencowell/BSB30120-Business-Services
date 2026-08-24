"use strict";

(() => {
  const course = window.COURSE;
  if (!course) return;
  const media = window.MEDIA || { videos: [], moduleMappings: [] };

  const page = document.body.dataset.page || "home";
  const params = new URLSearchParams(window.location.search);
  const storageKey = course.namespace;
  let lastModalTrigger = null;
  let saveTimer = null;

  const esc = (value = "") => String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

  const defaultState = () => ({
    schema: 1,
    courseId: course.id,
    courseVersion: course.version,
    savedAt: null,
    lessons: {},
    activities: {}
  });

  function readState() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (parsed.schema !== 1 || parsed.courseId !== course.id) return defaultState();
      parsed.lessons ||= {};
      parsed.activities ||= {};
      return parsed;
    } catch (_error) {
      return defaultState();
    }
  }

  function writeState(state, statusElement) {
    state.savedAt = new Date().toISOString();
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      if (statusElement) {
        statusElement.textContent = "Saved in this browser";
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => { statusElement.textContent = ""; }, 2200);
      }
      return true;
    } catch (_error) {
      if (statusElement) statusElement.textContent = "Could not save in this browser. Use Backup now.";
      return false;
    }
  }

  function lessonKey(taskId, moduleId) { return `t${taskId}m${moduleId}`; }
  function activityKey(taskId) { return `task-${taskId}`; }
  function hasMeaningfulActivity(record) {
    return record && !Array.isArray(record) && Object.values(record).some((value) => {
      const text = String(value ?? "").trim();
      return value === true || (value !== false && text !== "" && text !== "Choose…");
    });
  }
  function hasMeaningfulEvidence(record) {
    if (!record || Array.isArray(record)) return false;
    return ["context", "decision", "reasoning", "result"].some((field) => String(record[field] || "").trim()) || Object.values(record.quality || {}).some(Boolean);
  }
  function findTask(id) { return course.tasks.find((task) => task.id === Number(id)); }
  function findModule(task, id) { return task?.modules.find((module) => module.id === Number(id)); }

  function fileSlug(value) {
    return String(value)
      .normalize("NFKD")
      .replaceAll("’", "")
      .replaceAll("'", "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/-+/g, "-");
  }

  function presentationFilename(task, module) {
    return `T${String(task.id).padStart(2, "0")}-M${String(module.id).padStart(2, "0")}-${fileSlug(module.title)}.pptx`;
  }

  function presentationHref(task, module) {
    return `downloads/presentations/${encodeURIComponent(presentationFilename(task, module))}`;
  }

  function moduleCode(taskId, moduleId) { return `T${taskId}M${moduleId}`; }
  function moduleMedia(taskId, moduleId) { return media.moduleMappings.find((item) => item.module === moduleCode(taskId, moduleId)); }
  function mediaVideo(id) { return media.videos.find((item) => item.id === id); }

  function pageLinkCurrent(href) {
    if (page === "home" && href === "index.html") return true;
    if ((page === "task" || page === "lesson") && href === "index.html#tasks") return true;
    if (page === "activities" && href === "activities.html") return true;
    if (page === "record" && href === "learning-record.html") return true;
    if ((page === "presentations" || page === "presentation") && href === "presentations.html") return true;
    if (page === "videos" && href === "video-library.html") return true;
    if (page === "resources" && href === "resources.html") return true;
    if (page === "teacher" && href === "teacher.html") return true;
    return false;
  }

  function renderHeader() {
    const header = document.getElementById("site-header");
    const links = [
      ["index.html", "Home"],
      ["index.html#tasks", "Learning"],
      ["activities.html", "Activities"],
      ["learning-record.html", "Learning record"],
      ["presentations.html", "Presentations"],
      ["video-library.html", "Videos"],
      ["resources.html", "Resources"],
      ["teacher.html", "Teacher"]
    ];
    header.className = "site-header";
    header.innerHTML = `
      <div class="nav-shell">
        <a class="brand" href="index.html" aria-label="Business Services home">
          <span class="brand-mark" aria-hidden="true">BSB</span>
          <span class="brand-text">Business Services<small>Supplementary learning</small></span>
        </a>
        <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
        <nav class="site-nav" id="site-nav" aria-label="Main navigation">
          ${links.map(([href, label]) => `<a href="${href}"${pageLinkCurrent(href) ? ' aria-current="page"' : ""}>${label}</a>`).join("")}
          <a href="${esc(course.mainMenuUrl)}">Main Menu</a>
        </nav>
      </div>`;

    const toggle = header.querySelector(".menu-toggle");
    const nav = header.querySelector(".site-nav");
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      nav.dataset.open = String(!open);
    });
    nav.addEventListener("click", (event) => {
      if (event.target.closest("a")) {
        toggle.setAttribute("aria-expanded", "false");
        nav.dataset.open = "false";
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && nav.dataset.open === "true") {
        nav.dataset.open = "false";
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
  }

  function renderFooter() {
    const footer = document.getElementById("site-footer");
    footer.className = "site-footer";
    footer.innerHTML = `<div class="footer-shell">
      <p><strong>${esc(course.qualification)}</strong><br>Supplementary learning only. Formal assessment, assessor instructions and competency decisions remain with ${esc(course.rto)}.</p>
      <p><a href="presentations.html">Presentation library</a><br><a href="video-library.html">Video library</a><br><a href="resources.html">Authorised resources</a><br><a href="teacher.html">Teacher sign-off</a></p>
    </div>`;
  }

  function taskProgress(task, state = readState()) {
    const complete = task.modules.filter((module) => state.lessons[lessonKey(task.id, module.id)]?.reviewed).length;
    return { complete, total: task.modules.length, percentage: Math.round((complete / task.modules.length) * 100) };
  }

  function courseProgress(state = readState()) {
    const modules = course.tasks.flatMap((task) => task.modules.map((module) => [task.id, module.id]));
    const complete = modules.filter(([taskId, moduleId]) => state.lessons[lessonKey(taskId, moduleId)]?.reviewed).length;
    return { complete, total: modules.length, percentage: Math.round((complete / modules.length) * 100) };
  }

  function progressHTML(progress, label) {
    return `<div class="progress-shell" aria-label="${esc(label)}">
      <div class="progress-track" aria-hidden="true"><div class="progress-bar" style="width:${progress.percentage}%"></div></div>
      <div class="progress-label"><span>${esc(label)}</span><span>${progress.complete} of ${progress.total} reviewed</span></div>
    </div>`;
  }

  function unitList(units) {
    return `<ul class="unit-list" aria-label="Related units">${units.map((unit) => `<li title="${esc(unit.title)}">${esc(unit.code)}</li>`).join("")}</ul>`;
  }

  function renderHome() {
    const main = document.getElementById("main");
    const progress = courseProgress();
    main.innerHTML = `
      <section class="hero">
        <div class="page-shell hero-grid">
          <div>
            <p class="eyebrow">Senior VET · ${esc(course.cohort)}</p>
            <h1>Business work, made usable.</h1>
            <p class="lede">Thirty source-grounded learning modules build the digital, safety, communication, wellbeing, document, sustainability and problem-solving skills behind the authorised course.</p>
            <div class="hero-actions">
              <a class="button primary" href="#tasks">Choose a task</a>
              <a class="button ghost" href="learning-record.html">Continue saved work</a>
            </div>
          </div>
          <aside class="hero-note" aria-label="Assessment boundary">
            <strong>Supplementary learning</strong>
            <p>This site helps you learn and rehearse. It does not replace the RTO task, accept a formal submission or decide competence.</p>
            ${progressHTML(progress, "Course learning progress")}
          </aside>
        </div>
      </section>
      <div class="page-shell">
        <section class="section">
          <p class="eyebrow">Connected learning package</p>
          <h2>Teach it, watch it, then keep the evidence</h2>
          <div class="resource-grid">
            <article class="card"><span class="status-chip current">30 × 8-slide decks</span><h3>Presentation library</h3><p>Open the classroom web deck or download an editable PowerPoint with realistic workplace imagery and presenter notes.</p><a class="button secondary" href="presentations.html">Open presentations</a></article>
            <article class="card"><span class="status-chip current">29 matched + 1 equivalent</span><h3>Video library</h3><p>Use validated, click-to-load clips with a Watch for prompt, follow-up response and non-video learning path.</p><a class="button secondary" href="video-library.html">Open videos</a></article>
            <article class="card"><span class="status-chip current">30 structured builders</span><h3>Learning record</h3><p>Keep Context → Decision → Reasoning → Result evidence, then back up or print the device-local record.</p><a class="button secondary" href="learning-record.html">Open learning record</a></article>
          </div>
        </section>
        <section class="section" id="tasks">
          <p class="eyebrow">Seven-task course map</p>
          <h2>Choose the work you are preparing for</h2>
          <p class="section-intro">Start with the task your teacher is currently delivering. Task dates and formal assessment conditions stay in Classroom, Evidence Central or the current RTO location.</p>
          <div class="task-grid">
            ${course.tasks.map((task) => {
              const tp = taskProgress(task);
              return `<article class="card task-card">
                <span class="task-number">Task ${task.id} · ${task.hours} hours</span>
                <h3>${esc(task.title)}</h3>
                <p>${esc(task.purpose)}</p>
                ${unitList(task.units)}
                ${progressHTML(tp, "Learning progress")}
                <a class="button secondary" href="task.html?id=${task.id}">Open Task ${task.id}</a>
              </article>`;
            }).join("")}
          </div>
        </section>
        <section class="section">
          <div class="boundary">
            <strong>The real assessment stays authoritative</strong>
            Your current RTO student package, assessor instructions and teacher directions control assessment. Saved checks, activities and written responses here are formative learning evidence only—not a submission or competency decision.
          </div>
          <div class="button-row">
            <a class="button" href="activities.html">Open applied learning</a>
            <a class="button secondary" href="resources.html">Open authorised resources</a>
          </div>
        </section>
      </div>`;
  }

  function renderTask() {
    const task = findTask(params.get("id"));
    const main = document.getElementById("main");
    if (!task) return renderNotFound("Task not found", "Return to the course map and choose a task.");
    document.title = `Task ${task.id}: ${task.title} | Business Services`;
    const progress = taskProgress(task);
    const needsConfirm = task.assessmentState.includes("Teacher/RTO");
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell">
        <nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Task ${task.id}</nav>
        <p class="eyebrow">Task ${task.id} · ${task.hours} indicative hours</p>
        <h1>${esc(task.title)}</h1>
        <p class="lede">${esc(task.purpose)}</p>
        ${unitList(task.units)}
        ${progressHTML(progress, "Task learning progress")}
      </div></section>
      <div class="page-shell">
        <section class="section">
          <div class="${needsConfirm ? "warning" : "boundary"}">
            <strong>${needsConfirm ? "Teacher/RTO to confirm formal task details" : "Controlled assessment package located"}</strong>
            ${esc(task.assessmentState)}. This hub teaches prerequisite ideas and rehearsal only. Open the formal task from the authorised location your teacher confirms.
          </div>
        </section>
        <section class="section">
          <p class="eyebrow">Start here</p>
          <h2>Build the learning in sequence</h2>
          <div class="module-grid">
            ${task.modules.map((module, index) => {
              const saved = readState().lessons[lessonKey(task.id, module.id)];
              return `<article class="card">
                <span class="module-number">${saved?.reviewed ? "Reviewed" : `Module ${index + 1}`}</span>
                <h3>${esc(module.title)}</h3>
                <p>${esc(module.purpose)}</p>
                <a class="button secondary" href="lesson.html?task=${task.id}&module=${module.id}">${index === 0 ? "Start module" : "Open module"}</a>
              </article>`;
            }).join("")}
          </div>
        </section>
        <section class="section">
          <h2>Practise before formal assessment</h2>
          <p class="section-intro">The applied activity uses a fresh fictional context and does not reproduce the RTO task.</p>
          <div class="button-row">
            <a class="button" href="activities.html#task-${task.id}">${esc(task.activityTitle)}</a>
            <a class="button secondary" href="presentations.html#task-${task.id}">Presentation library</a>
            <a class="button secondary" href="learning-record.html">View saved learning record</a>
            <a class="button secondary" href="resources.html#controlled">Open controlled resources</a>
          </div>
        </section>
      </div>`;
  }

  function lessonNavigation(task, module) {
    const index = task.modules.findIndex((item) => item.id === module.id);
    const previous = task.modules[index - 1];
    const next = task.modules[index + 1];
    return `<div class="button-row">
      ${previous ? `<a class="button secondary" href="lesson.html?task=${task.id}&module=${previous.id}">Previous module</a>` : `<a class="button secondary" href="task.html?id=${task.id}">Task hub</a>`}
      ${next ? `<a class="button" href="lesson.html?task=${task.id}&module=${next.id}">Next module</a>` : `<a class="button" href="activities.html#task-${task.id}">Task activity</a>`}
    </div>`;
  }

  function videoPackageHTML(task, module, saved = {}) {
    const mapping = moduleMedia(task.id, module.id);
    if (!mapping) return "";
    if (mapping.outcome === "GAP") {
      return `<section class="section video-package video-equivalent" id="video-learning">
        <p class="eyebrow">Purpose-built media equivalent</p>
        <h2>Use the annotated lesson visual for this decision</h2>
        <div class="warning"><strong>Honest video gap</strong>${esc(mapping.gapReason)}</div>
        <p><strong>Use instead:</strong> ${esc(mapping.nonVideoFallback)}</p>
        <label for="video-response-${task.id}-${module.id}">Evidence response</label>
        <span class="field-hint">${esc(mapping.followUp)}</span>
        <textarea id="video-response-${task.id}-${module.id}" data-video-response placeholder="Record the comparison or decision this equivalent helped you make.">${esc(saved.videoResponse || "")}</textarea>
        <p><strong>Boundary:</strong> ${esc(mapping.boundary)}</p>
      </section>`;
    }
    const video = mediaVideo(mapping.videoId);
    if (!video) return "";
    return `<section class="section video-package" id="video-learning">
      <p class="eyebrow">Source-linked video</p>
      <h2>${esc(video.title)}</h2>
      <p class="video-meta">${esc(video.channel)} · ${esc(video.duration)} · validated ${esc(media.validationDate)}</p>
      <div class="video-learning-grid">
        <div class="video-frame" data-video-frame data-video-id="${esc(video.id)}" data-video-title="${esc(video.title)}">
          <img src="${esc(video.thumbnail)}" alt="Thumbnail for ${esc(video.title)}, supplied by ${esc(video.channel)}" loading="lazy">
          <button class="video-play" type="button" data-video-play aria-label="Load video: ${esc(video.title)}"><span aria-hidden="true">▶</span> Load video</button>
        </div>
        <div class="video-guidance">
          <p><strong>Watch for:</strong> ${esc(mapping.watchFor)}</p>
          <p><strong>If streaming is unavailable:</strong> ${esc(mapping.nonVideoFallback)}</p>
          <p><strong>Boundary:</strong> ${esc(mapping.boundary)}</p>
          <a href="${esc(video.url)}" target="_blank" rel="noopener">Open in YouTube</a>
        </div>
      </div>
      <div class="field">
        <label for="video-response-${task.id}-${module.id}">After watching</label>
        <span class="field-hint">${esc(mapping.followUp)}</span>
        <textarea id="video-response-${task.id}-${module.id}" data-video-response placeholder="Use the exact Watch for prompt, then connect it to the module decision.">${esc(saved.videoResponse || "")}</textarea>
      </div>
    </section>`;
  }

  function bindVideoPlayers(root = document) {
    const bindFrame = (frame) => {
      const launch = frame.querySelector("[data-video-play]");
      if (!launch) return;
      const original = frame.innerHTML;
      const title = frame.dataset.videoTitle;
      let onEscape = null;
      const close = () => {
        if (onEscape) document.removeEventListener("keydown", onEscape);
        onEscape = null;
        frame.innerHTML = original;
        const restored = frame.querySelector("[data-video-play]");
        restored?.focus();
        bindFrame(frame);
      };
      launch.addEventListener("click", () => {
        frame.innerHTML = `<iframe title="${esc(title)}" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(frame.dataset.videoId)}?rel=0" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe><button class="button video-close" type="button">Close / stop video</button>`;
        const closeButton = frame.querySelector(".video-close");
        closeButton.addEventListener("click", close);
        closeButton.focus();
        onEscape = (event) => {
          if (event.key !== "Escape" || !frame.querySelector("iframe")) return;
          close();
        };
        document.addEventListener("keydown", onEscape);
      });
    };
    root.querySelectorAll("[data-video-frame]").forEach(bindFrame);
  }

  function renderLesson() {
    const task = findTask(params.get("task"));
    const module = findModule(task, params.get("module"));
    if (!task || !module) return renderNotFound("Learning module not found", "Return to the course map and choose a module.");
    document.title = `${module.title} | Task ${task.id} Business Services`;
    const state = readState();
    const key = lessonKey(task.id, module.id);
    const saved = state.lessons[key] || { checks: {}, capstone: "", evidence: {}, reviewed: false };
    const evidence = saved.evidence || {};
    const reasoning = evidence.reasoning || saved.capstone || "";
    const main = document.getElementById("main");
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell">
        <nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / <a href="task.html?id=${task.id}">Task ${task.id}</a> / Module ${module.id}</nav>
        <p class="eyebrow">Task ${task.id} · Module ${module.id}</p>
        <h1>${esc(module.title)}</h1>
        <p class="lede">${esc(module.purpose)}</p>
      </div></section>
      <div class="page-shell lesson-layout">
        <article class="lesson-copy">
          <section class="section teaching-deck-callout" aria-label="Teaching presentation">
            <p class="eyebrow">Teach, retrieve and apply</p>
            <h2>Use the eight-slide teaching deck</h2>
            <p>Start with the module purpose, work through three taught ideas, then finish with retrieval and a structured evidence response.</p>
            <div class="button-row">
              <a class="button" href="presentation.html?task=${task.id}&module=${module.id}">Open web presentation</a>
              <a class="button secondary" href="${presentationHref(task, module)}" download>Download editable PowerPoint</a>
              <a class="button secondary" href="presentations.html#task-${task.id}">Open presentation library</a>
            </div>
          </section>
          <section class="section">
            <h2>What you need to understand</h2>
            ${module.theory.map((paragraph) => `<p>${esc(paragraph)}</p>`).join("")}
            <div class="workplace-example"><h3>Workplace example</h3><p>${esc(module.example)}</p><p><small>Harbourview Business Centre is a fresh fictional practice context. It is not the RTO assessment scenario.</small></p></div>
          </section>
          <figure class="visual-block">
            <img src="${esc(module.photo)}" alt="${esc(module.alt)}" loading="lazy">
            <figcaption class="visual-copy">
              <p>${esc(module.caption)}</p>
              <p class="notice-prompt"><strong>Notice:</strong> ${esc(module.notice)}</p>
              <div class="visual-actions"><button class="button secondary small open-image" type="button" data-image="${esc(module.photo)}" data-alt="${esc(module.alt)}">Open larger</button></div>
            </figcaption>
          </figure>
          ${videoPackageHTML(task, module, saved)}
          <section class="section" id="checks">
            <h2>Check your thinking</h2>
            <p class="section-intro">Choose an answer, then use the feedback to improve your reasoning. These are formative checks, not assessment marks.</p>
            ${module.checks.map((check, checkIndex) => `<div class="check-block" data-check="${checkIndex}">
              <fieldset><legend>${checkIndex + 1}. ${esc(check.question)}</legend>
                ${check.options.map((option, optionIndex) => `<label class="option"><input type="radio" name="check-${checkIndex}" value="${optionIndex}"${Number(saved.checks?.[checkIndex]?.selected) === optionIndex ? " checked" : ""}> <span>${esc(option.text)}</span></label>`).join("")}
              </fieldset>
              <button class="button small check-answer" type="button">Check answer</button>
              <div class="feedback" role="status" aria-live="polite"></div>
            </div>`).join("")}
          </section>
          <section class="section capstone evidence-builder" id="capstone">
            <p class="eyebrow">Formative learning evidence</p>
            <h2>Build an honest evidence record</h2>
            <p>${esc(module.capstone)}</p>
            <p class="section-intro">Use all four stages. They save automatically on this device and remain formative learning—not a formal submission or competency decision.</p>
            <div class="evidence-steps" aria-label="Read, select, explain and check evidence process">
              <div><strong>1 · Read</strong><span>Name the supplied or teacher-authorised context.</span></div>
              <div><strong>2 · Select</strong><span>Identify the decision, action or evidence that matters.</span></div>
              <div><strong>3 · Explain</strong><span>Use the module idea to justify your reasoning.</span></div>
              <div><strong>4 · Check</strong><span>Add the result, feedback and a specific next step.</span></div>
            </div>
            <div class="field">
              <label for="evidence-context">Context or source</label>
              <span class="field-hint">What supplied scenario, approved practice or teacher-authorised lesson are you responding to? Keep people and private records out.</span>
              <textarea id="evidence-context" data-evidence-field="context" placeholder="Name the context and source without copying controlled assessment material.">${esc(evidence.context || "")}</textarea>
            </div>
            <div class="field">
              <label for="evidence-decision">Decision, action or evidence selected</label>
              <span class="field-hint">State exactly what you would choose, do, observe or use.</span>
              <textarea id="evidence-decision" data-evidence-field="decision" placeholder="I would… / The relevant evidence is…">${esc(evidence.decision || "")}</textarea>
            </div>
            <div class="field">
              <label for="evidence-reasoning">Explanation and justification</label>
              <span class="field-hint">${esc(module.starter)}</span>
              <textarea id="evidence-reasoning" data-evidence-field="reasoning" placeholder="Explain the workplace reason and likely consequence.">${esc(reasoning)}</textarea>
            </div>
            <div class="field">
              <label for="evidence-result">Result, feedback and next step</label>
              <span class="field-hint">What result or feedback would you check, and what specific improvement follows?</span>
              <textarea id="evidence-result" data-evidence-field="result" placeholder="The result or feedback was… Next time I will…">${esc(evidence.result || "")}</textarea>
            </div>
            <fieldset class="evidence-quality"><legend>Evidence-quality check</legend>
              <label class="option"><input type="checkbox" data-quality="own"${evidence.quality?.own ? " checked" : ""}> <span>This record shows my own reasoning or observation.</span></label>
              <label class="option"><input type="checkbox" data-quality="specific"${evidence.quality?.specific ? " checked" : ""}> <span>I used a specific workplace reason, result or consequence.</span></label>
              <label class="option"><input type="checkbox" data-quality="bounded"${evidence.quality?.bounded ? " checked" : ""}> <span>I did not invent a local procedure, assessor observation or competency result.</span></label>
            </fieldset>
            <p class="save-status" id="lesson-save-status" aria-live="polite"></p>
            <label class="option"><input id="module-reviewed" type="checkbox"${saved.reviewed ? " checked" : ""}> <span>I have reviewed this learning module. This is a progress marker, not an assessment result.</span></label>
          </section>
          ${lessonNavigation(task, module)}
        </article>
        <aside class="lesson-aside" aria-label="Module guide">
          <div class="card"><span class="module-number">Success</span><h3>By the end</h3><ul class="success-list">${module.success.map((item) => `<li>${esc(item)}</li>`).join("")}</ul></div>
          <div class="card"><h3>Rehearse the work</h3><p>${esc(task.activityTitle)} gives you a fresh practice context before the higher-order response.</p><a class="button secondary" href="activities.html#task-${task.id}">Open activity</a></div>
          <div class="warning"><strong>Assessment boundary</strong>Use the current controlled RTO task and teacher directions for formal evidence, submission and competency decisions.</div>
        </aside>
      </div>
      <div class="modal" id="image-modal" role="dialog" aria-modal="true" aria-label="Larger learning image">
        <div class="modal-dialog"><button class="button modal-close" type="button">Close</button><img alt="Larger view of the lesson photograph" hidden></div>
      </div>`;

    bindLesson(task, module, state, key);
    bindImageModal();
  }

  function bindLesson(task, module, state, key) {
    state.lessons[key] ||= { checks: {}, capstone: "", evidence: {}, reviewed: false };
    state.lessons[key].evidence ||= {};
    state.lessons[key].evidence.quality ||= {};
    const status = document.getElementById("lesson-save-status");
    document.querySelectorAll(".check-block").forEach((block) => {
      const checkIndex = Number(block.dataset.check);
      const check = module.checks[checkIndex];
      const button = block.querySelector(".check-answer");
      const feedback = block.querySelector(".feedback");
      button.addEventListener("click", () => {
        const selected = block.querySelector("input[type=radio]:checked");
        if (!selected) {
          feedback.dataset.state = "try";
          feedback.textContent = "Choose an option first, then check your reasoning.";
          return;
        }
        const optionIndex = Number(selected.value);
        const option = check.options[optionIndex];
        feedback.dataset.state = option.correct ? "correct" : "try";
        feedback.textContent = option.feedback;
        state.lessons[key].checks[checkIndex] = { selected: optionIndex, correct: option.correct, checkedAt: new Date().toISOString() };
        writeState(state, status);
      });
    });
    document.querySelectorAll("[data-evidence-field]").forEach((field) => {
      field.addEventListener("input", () => {
        state.lessons[key].evidence[field.dataset.evidenceField] = field.value;
        if (field.dataset.evidenceField === "reasoning") state.lessons[key].capstone = field.value;
        writeState(state, status);
      });
    });
    document.querySelectorAll("[data-quality]").forEach((box) => {
      box.addEventListener("change", () => {
        state.lessons[key].evidence.quality[box.dataset.quality] = box.checked;
        writeState(state, status);
      });
    });
    document.querySelectorAll("[data-video-response]").forEach((field) => {
      field.addEventListener("input", () => {
        state.lessons[key].videoResponse = field.value;
        writeState(state, status);
      });
    });
    bindVideoPlayers();
    const reviewed = document.getElementById("module-reviewed");
    reviewed.addEventListener("change", () => {
      state.lessons[key].reviewed = reviewed.checked;
      state.lessons[key].reviewedAt = reviewed.checked ? new Date().toISOString() : null;
      writeState(state, status);
    });
  }

  function bindImageModal() {
    const modal = document.getElementById("image-modal");
    if (!modal) return;
    const image = modal.querySelector("img");
    const close = modal.querySelector(".modal-close");
    const open = (trigger) => {
      lastModalTrigger = trigger;
      image.src = trigger.dataset.image;
      image.alt = trigger.dataset.alt;
      image.hidden = false;
      modal.setAttribute("open", "");
      close.focus();
    };
    const shut = () => {
      modal.removeAttribute("open");
      image.removeAttribute("src");
      image.alt = "Larger view of the lesson photograph";
      image.hidden = true;
      lastModalTrigger?.focus();
    };
    document.querySelectorAll(".open-image").forEach((button) => button.addEventListener("click", () => open(button)));
    close.addEventListener("click", shut);
    modal.addEventListener("click", (event) => { if (event.target === modal) shut(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && modal.hasAttribute("open")) shut(); });
  }

  const activityConfigs = {
    1: {
      intro: "Choose the best digital tool for each fresh Harbourview job, then justify one choice.",
      rows: [
        ["Calculate and chart six weeks of enquiry totals", "Spreadsheet", "Use a spreadsheet when the work requires calculations and a chart."],
        ["Produce a polished one-page visitor guide", "Word processor", "Use a word processor when the finished page needs controlled text layout and formatting."],
        ["Coordinate a short same-day team update", "Approved team channel", "Use the approved team channel for quick internal coordination." ]
      ],
      options: ["Choose…", "Spreadsheet", "Word processor", "Approved team channel", "Image editor"]
    },
    2: {
      intro: "Separate hazard, risk and control, then prefer the response that acts closest to the source.",
      rows: [
        ["Loose cable across a shared walkway", "Hazard", "The loose cable is the source of possible harm, so it is the hazard."],
        ["A person may trip while carrying equipment", "Risk", "The possible trip and injury describe what may happen, so this is the risk."],
        ["Reroute and secure the cable away from traffic", "Control", "Rerouting and securing the cable is an action that reduces exposure, so it is the control."]
      ],
      options: ["Choose…", "Hazard", "Risk", "Control"]
    },
    3: {
      intro: "Match each message to a suitable channel, then rewrite a vague request.",
      rows: [
        ["A traceable routine update with an attachment", "Email", "Email suits a routine update that needs an attachment and a traceable record."],
        ["A sensitive misunderstanding needing clarification", "Private conversation", "A private conversation supports immediate clarification without broadcasting a sensitive issue."],
        ["A quick approved coordination message for the team", "Approved team channel", "Use the approved team channel for quick coordination that the whole team needs to see."]
      ],
      options: ["Choose…", "Email", "Private conversation", "Approved team channel", "Public social media"]
    }
  };

  function activitySelectRows(task, saved) {
    const config = activityConfigs[task.id];
    return `<div class="scenario-table-wrap"><table><thead><tr><th>Scenario</th><th>Your decision</th></tr></thead><tbody>
      ${config.rows.map((row, index) => `<tr><td>${esc(row[0])}</td><td><label class="visually-hidden" for="t${task.id}-choice-${index}">Decision for ${esc(row[0])}</label><select id="t${task.id}-choice-${index}" data-activity-field="choice-${index}">${config.options.map((option) => `<option${saved[`choice-${index}`] === option ? " selected" : ""}>${esc(option)}</option>`).join("")}</select></td></tr>`).join("")}
      </tbody></table></div>
      <div class="field"><label for="t${task.id}-reason">Explain one decision</label><textarea id="t${task.id}-reason" data-activity-field="reason" placeholder="Use the task purpose, audience, risk or workplace requirement in your reasoning.">${esc(saved.reason || "")}</textarea></div>
      <button class="button small activity-check" type="button">Check decisions</button>
      <div class="feedback activity-feedback" role="status" aria-live="polite"></div>`;
  }

  function activityPlanner(task, saved) {
    return `<div class="field"><label>Observable workplace factor<input type="text" data-activity-field="factor" value="${esc(saved.factor || "")}" placeholder="Describe the situation without blame or diagnosis."></label></div>
      <div class="field"><label>Work or wellbeing impact<textarea data-activity-field="impact" placeholder="What is affected, and how?">${esc(saved.impact || "")}</textarea></label></div>
      <div class="field"><label>Assertive opening<textarea data-activity-field="opening" placeholder="When… the impact is… I am requesting…">${esc(saved.opening || "")}</textarea></label></div>
      <div class="field"><label>Response if the first request is declined<textarea data-activity-field="negative" placeholder="A clarifying question, alternative or authorised next pathway.">${esc(saved.negative || "")}</textarea></label></div>
      <div class="field"><label>Review point<input type="text" data-activity-field="review" value="${esc(saved.review || "")}" placeholder="What will be checked, and when?"></label></div>`;
  }

  function activityPriorityAudit(task, saved) {
    const jobs = [
      "Correct an inaccurate client detail due today",
      "Supply figures that block a colleague’s report",
      "File routine closed records by next week",
      "Begin a high-impact guide due next month"
    ];
    return `<div class="scenario-table-wrap"><table><thead><tr><th>Work item</th><th>Order (1–4)</th></tr></thead><tbody>
      ${jobs.map((job, index) => `<tr><td>${esc(job)}</td><td><label class="visually-hidden" for="priority-${index}">Priority for ${esc(job)}</label><select id="priority-${index}" data-activity-field="priority-${index}"><option value="">Choose…</option>${[1,2,3,4].map((number) => `<option value="${number}"${String(saved[`priority-${index}`]) === String(number) ? " selected" : ""}>${number}</option>`).join("")}</select></td></tr>`).join("")}
      </tbody></table></div>
      <div class="field"><label>Justify the first two priorities<textarea data-activity-field="reason">${esc(saved.reason || "")}</textarea></label></div>
      <fieldset class="field"><legend><strong>Document quality audit</strong></legend>
        ${["Purpose and audience are clear","Names and figures match the source","Heading hierarchy is consistent","Language is concise and correct","Output was checked after export","Final name, storage and access are controlled"].map((item, index) => `<label class="option"><input type="checkbox" data-activity-field="audit-${index}"${saved[`audit-${index}`] ? " checked" : ""}> <span>${esc(item)}</span></label>`).join("")}
      </fieldset>`;
  }

  function activitySustainability(task, saved) {
    return `<div class="resource-grid">
      <div class="field"><label>Baseline resource use<input type="number" min="0" step="0.1" data-activity-field="baseline" value="${esc(saved.baseline || "")}"></label></div>
      <div class="field"><label>After-pilot resource use<input type="number" min="0" step="0.1" data-activity-field="after" value="${esc(saved.after || "")}"></label></div>
      <div class="field"><label>Unit and period<input type="text" data-activity-field="unit" value="${esc(saved.unit || "")}" placeholder="e.g. reams per four weeks"></label></div>
    </div>
    <button class="button small calculate-change" type="button">Calculate change</button>
    <div class="calculated" aria-live="polite">Enter comparable figures, then calculate. A change does not prove its cause.</div>
    <div class="field"><label>Evidence-aware interpretation<textarea data-activity-field="interpretation" placeholder="State the observed change, one possible explanation and what needs checking.">${esc(saved.interpretation || "")}</textarea></label></div>
    <div class="field"><label>Rewrite for inclusion<textarea data-activity-field="rewrite" placeholder="Rewrite: ‘Everyone can just read the dense slide later.’">${esc(saved.rewrite || "")}</textarea></label></div>`;
  }

  function activityDecisionMatrix(task, saved) {
    const options = ["Daily cut-off", "Automated alert", "Responsibility check"];
    const criteria = ["Effectiveness", "Access", "Ease"];
    return `<p>Score each option from 1 (weak) to 5 (strong). The matrix structures judgement; it does not create approval authority.</p>
      <div class="matrix-grid" role="group" aria-label="Decision matrix">
        <span class="matrix-head">Option</span>${criteria.map((criterion) => `<span class="matrix-head">${criterion}</span>`).join("")}
        ${options.map((option, row) => `<span>${option}</span>${criteria.map((criterion, column) => `<label class="visually-hidden" for="score-${row}-${column}">${criterion} score for ${option}</label><input id="score-${row}-${column}" type="number" min="1" max="5" data-activity-field="score-${row}-${column}" value="${esc(saved[`score-${row}-${column}`] || "")}">`).join("")}`).join("")}
      </div>
      <button class="button small calculate-matrix" type="button">Compare totals</button>
      <div class="calculated" aria-live="polite">Enter 1–5 for each criterion. Explain any uncertain score before recommending an option.</div>
      <div class="field"><label>Recommendation and uncertainty<textarea data-activity-field="recommendation">${esc(saved.recommendation || "")}</textarea></label></div>
      <div class="field"><label>Resource forecast<textarea data-activity-field="forecast" placeholder="State planned activity, current stock, expected use, lead time and safety margin.">${esc(saved.forecast || "")}</textarea></label></div>`;
  }

  function activityBody(task, saved) {
    if ([1,2,3].includes(task.id)) return activitySelectRows(task, saved);
    if (task.id === 4) return activityPlanner(task, saved);
    if (task.id === 5) return activityPriorityAudit(task, saved);
    if (task.id === 6) return activitySustainability(task, saved);
    return activityDecisionMatrix(task, saved);
  }

  function renderActivities() {
    const main = document.getElementById("main");
    const state = readState();
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Applied learning</nav><p class="eyebrow">Practice bank</p><h1>Use the idea, don’t just recognise it.</h1><p class="lede">Seven varied activities rehearse workplace decisions using fresh fictional information. Every response saves only in this browser.</p></div></section>
      <div class="page-shell">
        <div class="boundary"><strong>Formative practice only</strong>These records are useful for learning, revision, fast finishers and relief lessons. They are not RTO assessment evidence or a competency decision.</div>
        <nav class="activity-nav" aria-label="Activity list">${course.tasks.map((task) => `<a href="#task-${task.id}">Task ${task.id}</a>`).join("")}</nav>
        ${course.tasks.map((task) => {
          const saved = state.activities[activityKey(task.id)] || {};
          const intro = activityConfigs[task.id]?.intro || (task.id === 4 ? "Prepare a fresh, non-assessment conversation about a workplace wellbeing factor." : task.id === 5 ? "Prioritise work and audit a document-finalisation process." : task.id === 6 ? "Interpret a small resource-use change and improve an exclusionary communication." : "Use a decision matrix, then connect the recommendation to a resource forecast.");
          return `<section class="activity-panel" id="task-${task.id}" data-task="${task.id}">
            <p class="eyebrow">Task ${task.id} · ${esc(task.title)}</p><h2>${esc(task.activityTitle)}</h2><p>${esc(intro)}</p>
            ${activityBody(task, saved)}
            <p class="save-status" aria-live="polite"></p>
            <div class="button-row no-print"><a class="button secondary" href="task.html?id=${task.id}">Return to Task ${task.id}</a><button class="button secondary print-activity" type="button">Print this activity</button></div>
          </section>`;
        }).join("")}
      </div>`;
    bindActivities(state);
  }

  function bindActivities(state) {
    document.querySelectorAll(".activity-panel").forEach((panel) => {
      const taskId = Number(panel.dataset.task);
      const key = activityKey(taskId);
      const status = panel.querySelector(".save-status");
      panel.querySelectorAll("[data-activity-field]").forEach((field) => {
        const save = () => {
          state.activities[key] ||= {};
          state.activities[key][field.dataset.activityField] = field.type === "checkbox" ? field.checked : field.value;
          if (!hasMeaningfulActivity(state.activities[key])) delete state.activities[key];
          writeState(state, status);
        };
        field.addEventListener(field.type === "checkbox" || field.tagName === "SELECT" ? "change" : "input", save);
      });
      const checkButton = panel.querySelector(".activity-check");
      if (checkButton) checkButton.addEventListener("click", () => {
        const config = activityConfigs[taskId];
        const answers = config.rows.map((row, index) => panel.querySelector(`[data-activity-field="choice-${index}"]`)?.value === row[1]);
        const feedback = panel.querySelector(".activity-feedback");
        feedback.dataset.state = answers.every(Boolean) ? "correct" : "try";
        const corrections = answers.map((correct, index) => correct ? null : `Scenario ${index + 1}: ${config.rows[index][2]}`).filter(Boolean);
        feedback.textContent = answers.every(Boolean) ? "All decisions match the learning model. Use your written reason to explain why." : `${answers.filter(Boolean).length} of ${answers.length} decisions fit. ${corrections.join(" ")}`;
      });
      const changeButton = panel.querySelector(".calculate-change");
      if (changeButton) changeButton.addEventListener("click", () => {
        const baseline = Number(panel.querySelector('[data-activity-field="baseline"]').value);
        const after = Number(panel.querySelector('[data-activity-field="after"]').value);
        const output = panel.querySelector(".calculated");
        if (!(baseline > 0) || after < 0) return void (output.textContent = "Enter a baseline above zero and a valid after-pilot figure.");
        const change = ((after - baseline) / baseline) * 100;
        if (Math.abs(change) < 0.0001) {
          output.textContent = "Observed change: 0.0% (no change). This result does not prove why resource use stayed the same.";
        } else {
          output.textContent = `Observed change: ${Math.abs(change).toFixed(1)}% ${change < 0 ? "decrease" : "increase"}. This result does not prove why the change occurred.`;
        }
      });
      const matrixButton = panel.querySelector(".calculate-matrix");
      if (matrixButton) matrixButton.addEventListener("click", () => {
        const labels = ["Daily cut-off", "Automated alert", "Responsibility check"];
        const totals = labels.map((_label, row) => [0,1,2].reduce((sum, column) => sum + Number(panel.querySelector(`[data-activity-field="score-${row}-${column}"]`).value || 0), 0));
        const output = panel.querySelector(".calculated");
        if (totals.some((total) => total < 3 || total > 15)) return void (output.textContent = "Enter a score from 1 to 5 in every cell.");
        output.textContent = labels.map((label, index) => `${label}: ${totals[index]}/15`).join(" · ") + ". The highest total is a prompt for discussion, not automatic approval.";
      });
      panel.querySelector(".print-activity")?.addEventListener("click", () => {
        panel.setAttribute("data-print-focus", "true");
        window.print();
        panel.removeAttribute("data-print-focus");
      });
    });
  }

  function renderVideoLibrary() {
    const main = document.getElementById("main");
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Video library</nav><p class="eyebrow">Validated media</p><h1>Watch with a workplace purpose.</h1><p class="lede">Every clip is matched to a named Business Services decision. Nothing loads from YouTube until you choose it, and every package includes an exact prompt, follow-up and non-video path.</p></div></section>
      <div class="page-shell">
        ${course.tasks.map((task) => {
          const taskMappings = media.moduleMappings.filter((mapping) => mapping.outcome === "MATCHED" && mapping.module.startsWith(`T${task.id}M`));
          if (!taskMappings.length) return "";
          return `<section class="section" id="task-${task.id}"><p class="eyebrow">Task ${task.id}</p><h2>${esc(task.title)}</h2><div class="video-library-grid">
            ${taskMappings.map((mapping) => {
              const video = mediaVideo(mapping.videoId);
              const moduleId = Number(mapping.module.replace(/^T\d+M/, ""));
              return `<article class="card video-library-card">
                <div class="video-frame" data-video-frame data-video-id="${esc(video.id)}" data-video-title="${esc(video.title)}"><img src="${esc(video.thumbnail)}" alt="Thumbnail for ${esc(video.title)}, supplied by ${esc(video.channel)}" loading="lazy"><button class="video-play" type="button" data-video-play aria-label="Load video: ${esc(video.title)}"><span aria-hidden="true">▶</span> Load video</button></div>
                <span class="module-number">Module ${moduleId} · ${esc(video.duration)} · validated ${esc(media.validationDate)}</span>
                <h3>${esc(video.title)}</h3><p class="video-meta">${esc(video.channel)}</p>
                <p><strong>Watch for:</strong> ${esc(mapping.watchFor)}</p>
                <p><strong>After watching:</strong> ${esc(mapping.followUp)}</p>
                <p><strong>Fallback:</strong> ${esc(mapping.nonVideoFallback)}</p>
                <p><a href="lesson.html?task=${task.id}&module=${moduleId}#video-learning">Open Module ${moduleId} · ${esc(mapping.title)}</a></p>
                <a href="${esc(video.url)}" target="_blank" rel="noopener">Open in YouTube</a>
              </article>`;
            }).join("")}
          </div></section>`;
        }).join("")}
        <section class="section" id="honest-gap"><p class="eyebrow">Honest media equivalent</p><h2>Workplace wellbeing resources</h2>${media.moduleMappings.filter((item) => item.outcome === "GAP").map((mapping) => `<article class="card video-gap-card"><span class="status-chip confirm">Video gap kept visible</span><h3>${esc(mapping.title)}</h3><p>${esc(mapping.gapReason)}</p><p><strong>Use instead:</strong> ${esc(mapping.nonVideoFallback)}</p><p><strong>Follow-up:</strong> ${esc(mapping.followUp)}</p><p><strong>Teacher/RTO to confirm:</strong> ${esc(mapping.boundary)}</p><a class="button secondary" href="lesson.html?task=4&module=3#video-learning">Open the equivalent package</a></article>`).join("")}</section>
      </div>`;
    bindVideoPlayers();
  }

  function renderPresentations() {
    const main = document.getElementById("main");
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Presentations</nav><p class="eyebrow">Presentation library</p><h1>Thirty complete teaching decks.</h1><p class="lede">Every module has an eight-slide web presentation and an editable PowerPoint with a realistic workplace image, three taught ideas, retrieval, evidence construction and presenter notes.</p></div></section>
      <div class="page-shell">
        <div class="boundary"><strong>Teaching support, not an assessment instrument</strong>The current RTO package and trainer/assessor directions still control formal products, observations, submission and competency decisions.</div>
        ${course.tasks.map((task) => `<section class="section presentation-group" id="task-${task.id}">
          <p class="eyebrow">Task ${task.id} · ${esc(task.title)}</p>
          <h2>${task.modules.length} module presentations</h2>
          <div class="presentation-grid">
            ${task.modules.map((module) => `<article class="card presentation-card">
              <img src="${esc(module.photo)}" alt="${esc(module.alt)}" loading="lazy">
              <span class="module-number">Task ${task.id} · Module ${module.id}</span>
              <h3>${esc(module.title)}</h3>
              <p>8 editable slides · realistic visual · retrieval · evidence scaffold · presenter notes</p>
              <div class="button-row">
                <a class="button" href="presentation.html?task=${task.id}&module=${module.id}">Open web deck</a>
                <a class="button secondary" href="${presentationHref(task, module)}" download>Download PowerPoint</a>
                <a href="lesson.html?task=${task.id}&module=${module.id}">Open lesson</a>
              </div>
            </article>`).join("")}
          </div>
        </section>`).join("")}
      </div>`;
  }

  function deckSlide(body, label, number, className = "") {
    return `<section class="web-slide ${className}" data-deck-slide="${number - 1}" tabindex="-1" aria-label="Slide ${number} of 8"${number === 1 ? "" : " hidden"}>${body}<span class="web-slide-number">${number} / 8</span><span class="web-slide-label">${esc(label)}</span></section>`;
  }

  function renderPresentation() {
    const task = findTask(params.get("task"));
    const module = findModule(task, params.get("module"));
    if (!task || !module) return renderNotFound("Presentation not found", "Return to the presentation library and choose a module.");
    document.title = `${module.title} presentation | Business Services`;
    const moduleIndex = task.modules.findIndex((item) => item.id === module.id);
    const next = task.modules[moduleIndex + 1];
    const slideBodies = [
      `<div class="web-title-copy"><p class="eyebrow">Task ${task.id} · Module ${module.id}</p><h1>${esc(module.title)}</h1><p>${esc(module.purpose)}</p><strong>Understand it · test it · keep the evidence</strong></div><img src="${esc(module.photo)}" alt="${esc(module.alt)}">`,
      `<p class="eyebrow">Learning map</p><h2>Three ideas build one defensible workplace decision</h2><ol class="web-idea-map">${module.success.map((item) => `<li>${esc(item)}</li>`).join("")}</ol><p class="web-prompt"><strong>Retrieve:</strong> ${esc(module.notice)}</p>`,
      `<p class="eyebrow">Idea 1</p><h2>${esc(module.success[0])}</h2><div class="web-two-col"><p>${esc(module.theory[0])}</p><div class="web-decision-stack"><strong>Taught idea</strong><strong>Supplied context</strong><strong>Workplace result</strong></div></div>`,
      `<p class="eyebrow">Idea 2</p><h2>${esc(module.success[1])}</h2><div class="web-two-col"><p>${esc(module.theory[1])}</p><dl class="web-lens"><dt>Evidence</dt><dd>What in the context supports this?</dd><dt>Boundary</dt><dd>What current rule or authority still controls?</dd><dt>Check</dt><dd>What result or feedback would you review?</dd></dl></div>`,
      `<p class="eyebrow">Idea 3</p><h2>${esc(module.success[2])}</h2><div class="web-two-col"><div><h3>Worked workplace example</h3><p>${esc(module.example)}</p><small>Harbourview Business Centre is fictional practice—not the RTO assessment scenario.</small></div><ol class="web-steps"><li><strong>Read</strong>Identify the context and required result.</li><li><strong>Select</strong>Choose the action, decision or evidence that matters.</li><li><strong>Check</strong>Confirm the boundary, result and next step.</li></ol></div>`,
      `<p class="eyebrow">Retrieve</p><h2>Explain the decision—not just the answer</h2><ol class="web-retrieval"><li>${esc(module.checks[0].question)}</li><li>${esc(module.checks[1].question)}</li><li>What should you notice here: ${esc(module.notice)}</li></ol><strong class="web-prompt">Think · pair · justify with the module explanation</strong>`,
      `<p class="eyebrow">Construct evidence</p><h2>Read → Select → Explain → Check</h2><ol class="web-evidence-map"><li><strong>Read</strong>Name the supplied or teacher-authorised context.</li><li><strong>Select</strong>State the decision, action or evidence that matters.</li><li><strong>Explain</strong>${esc(module.starter)}</li><li><strong>Check</strong>Add the result, feedback and one specific next step.</li></ol><p class="web-prompt"><strong>Save it:</strong> use the module’s formative evidence builder.</p>`,
      `<p class="eyebrow">Close the loop</p><h2>Leave with one decision you can defend</h2><ol class="web-exit"><li>One idea I can explain</li><li>One workplace decision I can justify</li><li>One detail I would confirm before acting</li></ol><div class="web-next"><span>Evidence destination: module learning record</span><strong>${next ? `Next: ${esc(next.title)}` : `Next: ${esc(task.activityTitle)}`}</strong></div>`
    ];
    const notes = [
      `Name the workplace decision this module prepares students to make. Ask: ${module.notice}`,
      "Preview the three ideas and ask which one is most likely to prevent rework.",
      `Use the first check as an oral prompt: ${module.checks[0].question}`,
      `Use the module's second success criterion as the decision job: ${module.success[1]} Ask which evidence, boundary or result-check most changes the response. Keep local procedures with the current teacher/RTO source; do not invent one.`,
      `Read the fictional example as a decision trail. Follow with: ${module.checks[1].question}`,
      "Give quiet thinking time, then require students to explain the consequence of a weaker option.",
      `Model the response structure without supplying an answer. Application: ${module.capstone}`,
      "Use the three exit prompts and remind students that browser-local work should be backed up."
    ];
    const main = document.getElementById("main");
    main.innerHTML = `
      <div class="page-shell web-deck-page">
        <div class="web-deck-tools no-print"><a href="lesson.html?task=${task.id}&module=${module.id}">← Return to lesson</a><a class="button secondary" href="${presentationHref(task, module)}" download>Download editable PowerPoint</a><button class="button secondary" id="print-deck" type="button">Print / save PDF</button></div>
        <div class="web-deck" id="web-deck" aria-live="polite">
          ${slideBodies.map((body, index) => deckSlide(body, `Task ${task.id} · Module ${module.id}`, index + 1, index === 0 ? "web-slide-title" : "")).join("")}
          <div class="web-deck-controls no-print"><button class="button secondary" id="deck-prev" type="button">Previous</button><span id="deck-status">1 of 8</span><button class="button" id="deck-next" type="button">Next</button><button class="button secondary" id="deck-fullscreen" type="button">Full screen</button></div>
        </div>
        <details class="speaker-notes"><summary>Speaker notes and delivery prompts</summary>${notes.map((note, index) => `<section data-note="${index}"${index === 0 ? "" : " hidden"}><strong>Slide ${index + 1}</strong><p>${esc(note)}</p><p><small>Assessment boundary: the current RTO instrument and trainer/assessor directions control formal evidence and competency decisions.</small></p></section>`).join("")}</details>
      </div>`;
    bindPresentation();
  }

  function bindPresentation() {
    const slides = [...document.querySelectorAll("[data-deck-slide]")];
    const notes = [...document.querySelectorAll("[data-note]")];
    const previous = document.getElementById("deck-prev");
    const next = document.getElementById("deck-next");
    const status = document.getElementById("deck-status");
    let index = Math.max(0, Math.min(slides.length - 1, Number(location.hash.replace("#slide-", "")) - 1 || 0));
    const show = (newIndex, focus = false) => {
      index = Math.max(0, Math.min(slides.length - 1, newIndex));
      slides.forEach((slide, itemIndex) => { slide.hidden = itemIndex !== index; });
      notes.forEach((note, itemIndex) => { note.hidden = itemIndex !== index; });
      previous.disabled = index === 0;
      next.disabled = index === slides.length - 1;
      status.textContent = `${index + 1} of ${slides.length}`;
      history.replaceState(null, "", `#slide-${index + 1}`);
      if (focus) {
        slides[index].scrollTop = 0;
        slides[index].focus({ preventScroll: true });
        slides[index].scrollIntoView({ block: "start", inline: "nearest", behavior: "auto" });
      }
    };
    previous.addEventListener("click", () => show(index - 1, true));
    next.addEventListener("click", () => show(index + 1, true));
    document.addEventListener("keydown", (event) => {
      if (["ArrowRight", "PageDown"].includes(event.key)) { event.preventDefault(); show(index + 1, true); }
      if (["ArrowLeft", "PageUp"].includes(event.key)) { event.preventDefault(); show(index - 1, true); }
      if (event.key === "Home") { event.preventDefault(); show(0, true); }
      if (event.key === "End") { event.preventDefault(); show(slides.length - 1, true); }
    });
    document.getElementById("deck-fullscreen")?.addEventListener("click", async () => {
      const deck = document.getElementById("web-deck");
      if (!document.fullscreenElement) await deck.requestFullscreen?.(); else await document.exitFullscreen?.();
    });
    document.getElementById("print-deck")?.addEventListener("click", () => window.print());
    show(index);
  }

  function renderLearningRecord() {
    const main = document.getElementById("main");
    const state = readState();
    const savedLessons = [];
    course.tasks.forEach((task) => task.modules.forEach((module) => {
      const saved = state.lessons[lessonKey(task.id, module.id)];
      if (saved && (saved.capstone?.trim() || hasMeaningfulEvidence(saved.evidence) || saved.videoResponse?.trim() || Object.keys(saved.checks || {}).length || saved.reviewed)) savedLessons.push({ task, module, saved });
    }));
    const savedActivityTasks = course.tasks.filter((task) => hasMeaningfulActivity(state.activities[activityKey(task.id)]));
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Learning record</nav><p class="eyebrow">Browser-local record</p><h1>Your formative learning, in one place.</h1><p class="lede">Work saves on this device and browser. Back it up before changing device, clearing browser data or relying on it for revision.</p></div></section>
      <div class="page-shell">
        <section class="section record-tools no-print">
          <div class="boundary"><strong>Not an RTO submission</strong>This record organises your own formative learning. Exporting or printing it does not submit evidence or prove competence.</div>
          <div class="button-row"><button class="button" id="backup-record" type="button">Backup now</button><label class="button secondary" for="restore-record">Restore backup</label><input class="visually-hidden" id="restore-record" type="file" accept="application/json"><button class="button secondary" id="print-record" type="button">Print / save PDF</button><button class="button danger" id="reset-record" type="button">Reset local record</button></div>
          <p class="save-status" id="record-status" aria-live="polite"></p>
        </section>
        <section class="section">
          <h2>Saved module responses</h2>
          ${savedLessons.length ? `<div class="record-grid">${savedLessons.map(({ task, module, saved }) => {
            const correct = Object.values(saved.checks || {}).filter((item) => item.correct).length;
            const evidence = saved.evidence || {};
            const reasoning = evidence.reasoning || saved.capstone || "";
            return `<article class="card record-card"><span class="module-number">Task ${task.id} · Module ${module.id}</span><h3>${esc(module.title)}</h3><p class="record-meta">${correct} of ${module.checks.length} checks currently correct · ${saved.reviewed ? "Marked reviewed" : "Still in progress"}</p>
              <dl class="record-evidence">
                ${evidence.context?.trim() ? `<dt>Context or source</dt><dd>${esc(evidence.context)}</dd>` : ""}
                ${evidence.decision?.trim() ? `<dt>Decision, action or evidence</dt><dd>${esc(evidence.decision)}</dd>` : ""}
                ${reasoning.trim() ? `<dt>Explanation and justification</dt><dd>${esc(reasoning)}</dd>` : ""}
                ${evidence.result?.trim() ? `<dt>Result, feedback and next step</dt><dd>${esc(evidence.result)}</dd>` : ""}
                ${saved.videoResponse?.trim() ? `<dt>Video or media response</dt><dd>${esc(saved.videoResponse)}</dd>` : ""}
              </dl>
              ${hasMeaningfulEvidence(evidence) || saved.videoResponse?.trim() ? `<p class="record-meta">Evidence-quality checks: ${Object.values(evidence.quality || {}).filter(Boolean).length} of 3 selected.</p>` : `<p class="record-meta">No structured evidence response saved yet.</p>`}
              <a href="lesson.html?task=${task.id}&module=${module.id}">Continue module</a></article>`;
          }).join("")}</div>` : `<div class="empty-state"><h3>No saved module work yet</h3><p>Open a task, use the checks and type a higher-order response. It will appear here.</p><a class="button" href="index.html#tasks">Choose a task</a></div>`}
        </section>
        <section class="section"><h2>Saved activity records</h2>
          ${savedActivityTasks.length ? `<div class="record-grid">${savedActivityTasks.map((task) => `<article class="card"><span class="module-number">Task ${task.id}</span><h3>${esc(task.activityTitle)}</h3><p class="record-meta">A browser-local practice record exists.</p><a href="activities.html#task-${task.id}">Continue activity</a></article>`).join("")}</div>` : `<p class="empty-state">No applied-learning responses saved yet.</p>`}
        </section>
      </div>`;
    bindRecordTools(state);
  }

  function bindRecordTools(state) {
    const status = document.getElementById("record-status");
    document.getElementById("backup-record")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `Business-Services-learning-record-${new Date().toISOString().slice(0,10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      status.textContent = "Backup downloaded. Keep it somewhere you control.";
    });
    document.getElementById("restore-record")?.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const isRecordMap = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
        if (parsed.schema !== 1 || parsed.courseId !== course.id || !isRecordMap(parsed.lessons) || !isRecordMap(parsed.activities)) throw new Error("wrong record");
        if (!window.confirm("Restore this backup and replace the current local record?")) return;
        writeState(parsed, status);
        window.location.reload();
      } catch (_error) {
        status.textContent = "That file is not a valid Business Services learning-record backup.";
      } finally {
        event.target.value = "";
      }
    });
    document.getElementById("print-record")?.addEventListener("click", () => window.print());
    document.getElementById("reset-record")?.addEventListener("click", () => {
      if (!window.confirm("Reset all Business Services checks, written responses and activities saved in this browser? Download a backup first if you may need them.")) return;
      localStorage.removeItem(storageKey);
      window.location.reload();
    });
  }

  function resourceCard(label, description, href, badge = "Controlled link") {
    return `<article class="card"><span class="status-chip controlled">${esc(badge)}</span><h3>${esc(label)}</h3><p>${esc(description)}</p><a class="button secondary" href="${esc(href)}" target="_blank" rel="noopener">Open resource</a></article>`;
  }

  function renderResources() {
    const main = document.getElementById("main");
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Resources</nav><p class="eyebrow">Authorised destinations</p><h1>Use the source that controls the job.</h1><p class="lede">Classroom, Drive and the RTO Document Library may require your NSW Department of Education sign-in. This site links to controlled files rather than republishing them.</p></div></section>
      <div class="page-shell">
        <section class="section"><h2>Course learning libraries</h2><div class="resource-grid">
          <article class="card"><span class="status-chip current">30 module decks</span><h3>Presentation library</h3><p>Open an eight-slide web deck or download its editable PowerPoint with realistic imagery, presenter notes, retrieval and evidence scaffolding.</p><a class="button secondary" href="presentations.html">Open presentation library</a></article>
          <article class="card"><span class="status-chip current">29 matched modules</span><h3>Video library</h3><p>Use validated, purpose-matched video packages with click-to-load playback, Watch for prompts, follow-up evidence and non-video alternatives.</p><a class="button secondary" href="video-library.html">Open video library</a></article>
          <article class="card"><span class="status-chip current">30 evidence builders</span><h3>Learning record</h3><p>Review structured Context → Decision → Reasoning → Result records, back them up and print a formative evidence summary.</p><a class="button secondary" href="learning-record.html">Open learning record</a></article>
        </div></section>
        <section class="section" id="controlled"><h2>Student course resources</h2><div class="resource-grid">
          ${resourceCard("Google Classroom", "Current lesson sequence, teacher directions, class posts and approved task links.", course.destinations.classroom)}
          ${resourceCard("Class Drive folder", "Teacher-provided presentations, unit resources, templates and current class materials.", course.destinations.classDrive)}
          ${resourceCard("VET Training Assets Document Library", "RTO course documents and student packages. Use the current authorised file selected by your trainer.", course.destinations.documentLibrary)}
        </div></section>
        <section class="section"><h2>Current public authorities</h2><div class="resource-grid">
          ${resourceCard("NESA Business Services Framework", "Current Stage 6 syllabus, HSC relationship, work-placement information and support materials.", course.destinations.nesa, "Public official source")}
          ${resourceCard("National Training Register", "Current BSB30120 qualification identity, releases, packaging and unit links.", course.destinations.trainingRegister, "Public official source")}
        </div></section>
        <section class="section"><h2>Teacher-controlled planning sources</h2><p class="section-intro">These links support local delivery planning. They do not set public due dates or replace the current RTO assessment package.</p><div class="resource-grid">
          ${resourceCard("Scope & Sequence", "Seven-task, 240-hour course sequence for the local 2026–2027 class.", course.destinations.scope)}
          ${resourceCard("Units of Competency", "Local task-to-unit and assessment-mode planning sheet.", course.destinations.units)}
          ${resourceCard("Assessment Schedule", "Controlled planning file. A source conflict is recorded on the Teacher page and correction is required before public distribution.", course.destinations.assessmentSchedule)}
          ${resourceCard("Programming Overview", "Teacher-signed local Task 1 delivery record with several dates requiring correction.", course.destinations.programmingOverview)}
        </div></section>
        <section class="section"><div class="warning"><strong>Do not rely on a downloaded copy just because it is on your device.</strong>Check the current owner, version, date and approved location. Ask your trainer when two files disagree.</div></section>
      </div>`;
  }

  function renderTeacher() {
    const main = document.getElementById("main");
    const sourceRows = [
      ["NESA-BSV-2026", "Current Framework page", "Public", "BSBv8.1 / 2026 HSC and beyond"],
      ["RTO-TAS", "Training and Assessment Strategy", "Staff", "SHA-256 20d86923…fb53"],
      ["RTO-AS", "Assessment Schedule 2U2", "Controlled", "SHA-256 273443a4…b0c6; contaminated raw template text"],
      ["RTO-SP1–4", "Student Packages Tasks 1–4", "Controlled student", "Orientation only; no copied assessment content"],
      ["RTO-TP1–7", "Teaching Programs Tasks 1–7", "Staff", "Task 5–7 learning source; source defects recorded"],
      ["DRIVE-SCOPE", "Scope & Sequence PDF", "Staff", "SHA-256 e4c67af1…53f6; 7 pages inspected"],
      ["DRIVE-UNITS", "Units of Competency PDF", "Staff", "SHA-256 ecc6c992…a4c9; 1 page inspected"],
      ["DRIVE-PROGRAM", "Programming Overview 2026", "Staff", "SHA-256 26affd41…a881; Task 1 record"]
    ];
    main.innerHTML = `
      <section class="page-hero"><div class="page-shell"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / Teacher resources</nav><p class="eyebrow">Staff review route · network-aligned candidate</p><h1>Source boundaries stay visible after release.</h1><p class="lede">This route exposes no assessor guide or learner data. It records authority boundaries, source problems and the decisions still owned by the trainer/RTO.</p></div></section>
      <div class="page-shell">
        <section class="section"><div class="card teacher-gate"><span class="status-chip current">Release authority recorded</span><h2>Named public release approved</h2><p>Steve authorised publication on 25 August 2026, after independent acceptance, to <a href="https://stevencowell.github.io/BSB30120-Business-Services/">the Business Services GitHub Pages site</a>. That authority does not post work to Classroom, replace controlled RTO files or remove the confirmations below.</p><div class="button-row"><a class="button" href="downloads/Business-Services-Supplementary-Delivery-Program.docx">Download editable delivery program</a><a class="button secondary" href="manifests/source-map-v1.json">Download source map</a></div></div></section>
        <section class="section"><h2>Required Teacher/RTO confirmations</h2><p class="section-intro">Ticking this browser-local list is a review aid only. Record formal approval in the editable program or RTO system.</p><ul class="signoff-list">${course.confirmations.map((item, index) => `<li><label><input type="checkbox" data-signoff="${index}"> <span>${esc(item)}</span></label></li>`).join("")}</ul><p class="save-status" id="signoff-status" aria-live="polite"></p></section>
        <section class="section"><h2>Known source defects kept out of student copy</h2><div class="warning danger-note"><strong>Correction required</strong>The Assessment Schedule raw document layer contains copied “Hospitality Operations” text. Teaching Programs 2 and 3 include copied software/data overviews under unrelated units. Task 7 retains old-template and core/elective problems. Tasks 5–7 have no current student package in the inspected 2026 library selection.</div></section>
        <section class="section"><h2>Source register summary</h2><div class="scenario-table-wrap"><table class="source-table"><thead><tr><th>ID</th><th>Source</th><th>Access</th><th>Evidence</th></tr></thead><tbody>${sourceRows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p><a href="manifests/source-map-v1.json">Open the complete machine-readable source map</a></p></section>
        <section class="section"><h2>Assessment boundary</h2><div class="boundary"><strong>The candidate may orient and rehearse; it may not assess competence.</strong>Do not publish assessor guides, model answers, observations, private rubrics, task scenarios, learner records or uncontrolled copies of RTO packages. Formal destinations, conditions, sufficiency and competency decisions remain with the current RTO instrument and authorised assessor.</div></section>
      </div>`;
    bindTeacherSignoff();
  }

  function bindTeacherSignoff() {
    const key = `${storageKey}:teacher-signoff`;
    let values = {};
    try { values = JSON.parse(localStorage.getItem(key) || "{}"); } catch (_error) { values = {}; }
    const status = document.getElementById("signoff-status");
    document.querySelectorAll("[data-signoff]").forEach((box) => {
      box.checked = Boolean(values[box.dataset.signoff]);
      box.addEventListener("change", () => {
        values[box.dataset.signoff] = box.checked;
        try { localStorage.setItem(key, JSON.stringify(values)); status.textContent = "Review aid saved in this browser"; } catch (_error) { status.textContent = "Could not save this review aid"; }
      });
    });
  }

  function renderNotFound(title, message) {
    const main = document.getElementById("main");
    main.innerHTML = `<div class="page-shell"><div class="empty-state"><h1>${esc(title)}</h1><p>${esc(message)}</p><a class="button" href="index.html">Return home</a></div></div>`;
  }

  renderHeader();
  renderFooter();
  if (page === "home") renderHome();
  else if (page === "task") renderTask();
  else if (page === "lesson") renderLesson();
  else if (page === "activities") renderActivities();
  else if (page === "record") renderLearningRecord();
  else if (page === "presentations") renderPresentations();
  else if (page === "presentation") renderPresentation();
  else if (page === "videos") renderVideoLibrary();
  else if (page === "resources") renderResources();
  else if (page === "teacher") renderTeacher();
  else renderNotFound("Page not found", "Return to the course home page.");
})();
