---
layout: null
---
{% capture header_markup %}{% include home-header.html account=true %}{% endcapture -%}
{% capture header_styles %}{% include home-header.css account=true %}{% endcapture -%}
(() => {
  const tag = 'moony-studio-header';
  if (!window.customElements || !HTMLElement.prototype.attachShadow || customElements.get(tag)) return;

  // The markup and CSS are rendered from the homepage includes at build time.
  const markup = {{ header_markup | jsonify }};
  const styles = {{ header_styles | jsonify }};
  const fontUrl = new URL({{ site.data.branding.header_font_stylesheet | jsonify }}, location.origin).href;
  let fontStylesheet;

  customElements.define(tag, class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;

      const template = document.createElement('template');
      template.innerHTML = markup;
      const account = template.content.querySelector("moony-account");
      if (this.dataset.moonyAuth) account.dataset.moonyAuth = this.dataset.moonyAuth;
      const brand = template.content.querySelector('.home-header__brand');
      const logo = brand.querySelector('img');
      brand.href = new URL(brand.getAttribute('href'), location.origin).href;
      logo.src = new URL(logo.getAttribute('src'), location.origin).href;

      const pageLang = document.documentElement.lang;
      if (pageLang && !/^ko(?:-|$)/i.test(pageLang)) {
        brand.lang = 'en';
        brand.setAttribute('aria-label', brand.dataset.labelEn);
      }

      if (!fontStylesheet) {
        // Register the header's private font family at document level for shadow content.
        fontStylesheet = document.createElement('link');
        fontStylesheet.rel = 'stylesheet';
        fontStylesheet.href = fontUrl;
        document.head.append(fontStylesheet);
      }

      const style = document.createElement('style');
      style.textContent = styles;

      const hadFocus = this.contains(document.activeElement);
      // With no slot, the light DOM fallback leaves the rendered and accessibility trees.
      this.attachShadow({ mode: 'open' }).append(style, template.content);
      if (hadFocus) brand.focus({ preventScroll: true });
    }
  });
})();
