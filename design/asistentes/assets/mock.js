/* Interacciones mínimas de las maquetas: iconos, selección de asistente y avisos. */
(function () {
  const ICONS = {
    boxes:
      '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="M4 7.5 12 12l8-4.5"/><path d="M12 12v9"/><path d="m8 5.4 8 4.5"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
    container:
      '<rect x="3" y="8" width="18" height="12" rx="2.5"/><path d="M7 8v4M11 8v4M15 8v4M7 12h10"/><path d="M5 8V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5V8"/>',
    branch:
      '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 7.2v9.6"/><path d="M18 10.2c0 4.8-12 2.4-12 6.6"/>',
    activity: '<path d="M3 12h4l2.2-6 4 12 2.4-6H21"/>',
    code: '<path d="m8.5 8-4 4 4 4"/><path d="m15.5 8 4 4-4 4"/><path d="m13.4 5-2.8 14"/>',
    message:
      '<path d="M20 15.5a2.5 2.5 0 0 1-2.5 2.5H9l-4.5 3v-3.8A2.5 2.5 0 0 1 3 15.5v-8A2.5 2.5 0 0 1 5.5 5h12A2.5 2.5 0 0 1 20 7.5Z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    settings:
      '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.87l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.14.37.35.7.65.96.3.26.67.42 1.06.45H21v4h-.09a1.7 1.7 0 0 0-1.51 1.59Z"/>',
    send: '<path d="M12 19V5"/><path d="m5.5 11.5 6.5-6.5 6.5 6.5"/>',
    sparkles:
      '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m18.5 14 .9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z"/>',
    arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    shield:
      '<path d="M12 3 5 6v5.5c0 4.4 2.8 7.9 7 9.5 4.2-1.6 7-5.1 7-9.5V6l-7-3Z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
    sliders:
      '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z"/>',
  };

  function renderIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((node) => {
      if (node.dataset.iconReady) return;
      const key = node.getAttribute('data-icon');
      if (!ICONS[key]) return;
      node.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        ICONS[key] +
        '</svg>';
      node.dataset.iconReady = '1';
    });
  }

  let toastTimer = null;
  function toast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('show'), 2200);
  }

  const ASSISTANTS = {
    general: {
      name: 'Chat general',
      desc: 'Preguntas libres sin rol predefinido.',
      tone: 'tone-general',
      icon: 'message',
    },
    k8s: {
      name: 'Experto en Kubernetes',
      desc: 'Diagnóstico SRE, YAML y buenas prácticas de clúster.',
      tone: 'tone-k8s',
      icon: 'boxes',
    },
    tf: {
      name: 'Terraform / IaC',
      desc: 'Módulos, estado y planes sin sorpresas.',
      tone: 'tone-tf',
      icon: 'layers',
    },
    docker: {
      name: 'Docker & Compose',
      desc: 'Dockerfiles, redes, volúmenes y diagnóstico.',
      tone: 'tone-docker',
      icon: 'container',
    },
    cicd: {
      name: 'CI/CD & Git',
      desc: 'Pipelines, releases y estrategia de ramas.',
      tone: 'tone-cicd',
      icon: 'branch',
    },
    obs: {
      name: 'Observabilidad',
      desc: 'PromQL, alertas y trazas accionables.',
      tone: 'tone-obs',
      icon: 'activity',
    },
    arch: {
      name: 'Arquitecto de software',
      desc: 'Diseño, trade-offs y revisión de código.',
      tone: 'tone-arch',
      icon: 'code',
    },
  };

  function selectAssistant(id) {
    const info = ASSISTANTS[id];
    if (!info) return;

    document.querySelectorAll('.js-assistant').forEach((btn) => {
      const active = btn.dataset.assistant === id;
      btn.classList.toggle('is-active', active);
      if (btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed', String(active));
    });

    document.querySelectorAll('[data-active-name]').forEach((el) => {
      el.textContent = info.name;
    });
    document.querySelectorAll('[data-active-desc]').forEach((el) => {
      el.textContent = info.desc;
    });
    document.querySelectorAll('[data-active-tone]').forEach((el) => {
      el.classList.remove(
        'tone-general',
        'tone-k8s',
        'tone-tf',
        'tone-docker',
        'tone-cicd',
        'tone-obs',
        'tone-arch',
      );
      el.classList.add(info.tone);
    });
    document.querySelectorAll('[data-active-icon]').forEach((el) => {
      el.innerHTML = '';
      el.dataset.icon = info.icon;
      el.removeAttribute('data-icon-ready');
    });
    document.querySelectorAll('[data-active-placeholder]').forEach((el) => {
      el.setAttribute(
        'placeholder',
        id === 'general' ? 'Pregunta lo que quieras…' : 'Pregunta a ' + info.name + '…',
      );
    });
    renderIcons(document);
    document.dispatchEvent(new CustomEvent('assistant:change', { detail: info }));
    toast(id === 'general' ? 'Modo chat general' : 'Asistente seleccionado: ' + info.name);
  }

  function initToggles() {
    document.querySelectorAll('[data-toggle]').forEach((btn) => {
      const target = document.getElementById(btn.dataset.toggle);
      if (!target) return;
      const setOpen = (open) => {
        btn.setAttribute('aria-expanded', String(open));
        target.classList.toggle('is-open', open);
        target.hidden = false;
      };
      if (btn.dataset.open === 'true') setOpen(true);
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const open = btn.getAttribute('aria-expanded') === 'true';
        setOpen(!open);
      });
      document.addEventListener('click', (event) => {
        if (target.hasAttribute('data-backdrop') && event.target === target) {
          setOpen(false);
          return;
        }
        if (!target.contains(event.target) && !btn.contains(event.target)) {
          setOpen(false);
        }
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') setOpen(false);
      });
    });
  }

  function initActions() {
    document.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'send') {
          toast('Maqueta: aquí se enviaría el mensaje al asistente');
        } else if (action === 'manage') {
          toast('Maqueta: se abriría la gestión de asistentes');
        } else if (action === 'new-chat') {
          toast('Maqueta: nuevo chat');
        } else if (action === 'suggestion') {
          const text = btn.dataset.prompt || btn.textContent.trim();
          const box = document.querySelector('[data-composer]');
          if (box) {
            box.value = text;
            box.focus();
          }
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    renderIcons(document);
    document.querySelectorAll('.js-assistant').forEach((btn) => {
      btn.addEventListener('click', () => selectAssistant(btn.dataset.assistant));
    });
    initToggles();
    initActions();
  });

  window.MockUI = { selectAssistant, toast, renderIcons, ASSISTANTS };
})();
