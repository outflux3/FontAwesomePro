/**
 * Font Awesome Pro Icon inputfield
 *
 * The icon list is fetched once per page, on first use, and shared by every
 * field on it. Only matches are rendered — never the whole list — which is what
 * keeps this responsive where the core picker builds several thousand nodes on
 * its first keystroke.
 *
 * Two things here are deliberate, and both are easy to undo by accident.
 *
 * The panel is appended to <body> and positioned as `fixed` against the input's
 * bounding rect, rather than absolutely inside the field. Inside the field it is
 * at the mercy of every ancestor it happens to have: an admin theme that
 * positions the field (Konkat does), a Fieldset Tab, or `.InputfieldRepeater
 * { z-index: 1 }` in the core's own stylesheet. Any one of those makes a
 * stacking context that no z-index on the panel can climb out of, and an
 * `overflow` anywhere up the chain clips it instead. A fixed panel in the body
 * has no ancestors to lose to, so none of that can reach it.
 *
 * Nothing is bound per field. Every listener is delegated from the document, so
 * a field works however its markup arrived — a repeater item added by ajax, a
 * Repeater inside a Repeater Matrix item, a tab rendered on demand. This used to
 * bind listeners inside an init() that ran on DOMContentLoaded and on a short
 * list of jQuery events, scoped to each event's target; a field whose markup
 * arrived by any other path got no listener at all, and its Browse button did
 * nothing whatsoever.
 */
(function() {

	var cfg = null;
	var loading = null;   // shared promise, so several fields cause one fetch
	var icons = null;
	var open = null;      // the one picker currently showing its panel

	function config() {
		if(cfg === null) cfg = (window.ProcessWire && ProcessWire.config && ProcessWire.config.InputfieldFontAwesomePro) || {};
		return cfg;
	}

	function loadIcons() {
		if(icons) return Promise.resolve(icons);
		if(loading) return loading;
		var url = config().url;
		if(!url) return Promise.reject(new Error('no icon list URL in ProcessWire.config.InputfieldFontAwesomePro'));
		loading = fetch(url, { credentials: 'same-origin' })
			.then(function(r) {
				if(!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
				return r.json();
			})
			.then(function(list) { icons = list; return icons; });
		return loading;
	}

	function el(tag, cls, text) {
		var n = document.createElement(tag);
		if(cls) n.className = cls;
		if(text != null) n.textContent = text;
		return n;
	}

	function Picker(root) {

		var input = root.querySelector('.fap-pick__input');
		var preview = root.querySelector('[data-fap-preview]');
		var browse = root.querySelector('[data-fap-browse]');
		var labels = config().labels || {};
		var panel = null;
		var search = null;
		var results = null;
		var status = null;

		function setValue(name) {
			input.value = name;
			paint();
			input.dispatchEvent(new Event('change', { bubbles: true }));
		}

		function paint() {
			var v = (input.value || '').trim();
			preview.innerHTML = '';
			if(v) {
				var i = el('i');
				i.className = 'fa ' + v;
				preview.appendChild(i);
			}
		}

		function build() {

			panel = el('div', 'fap-pick__panel');
			search = el('input', 'fap-pick__search');
			search.type = 'search';
			search.placeholder = labels.search || 'Search icons…';
			status = el('div', 'fap-pick__status');
			results = el('div', 'fap-pick__results');
			panel.appendChild(search);
			panel.appendChild(status);
			panel.appendChild(results);

			// the body, not the field: see the note at the top of this file
			document.body.appendChild(panel);

			search.addEventListener('input', function() { filter(search.value); });

			results.addEventListener('click', function(e) {
				var tile = e.target.closest('[data-icon]');
				if(!tile) return;
				setValue(tile.getAttribute('data-icon'));
				close();
			});
		}

		/**
		 * Put the panel under the input, or over it where there is no room below
		 */
		function place() {

			if(!panel) return;

			var pad = 8;
			var r = input.getBoundingClientRect();
			var vw = document.documentElement.clientWidth;
			var vh = document.documentElement.clientHeight;

			var width = Math.max(r.width, 260);
			if(width > vw - pad * 2) width = vw - pad * 2;

			var left = r.left;
			if(left + width > vw - pad) left = vw - pad - width;
			if(left < pad) left = pad;

			panel.style.width = width + 'px';
			panel.style.left = left + 'px';

			// width is set before the height is read: wrapping depends on it
			var h = panel.offsetHeight;
			var below = vh - r.bottom - pad;
			var above = r.top - pad;
			var top = (h <= below || below >= above) ? r.bottom + 6 : r.top - 6 - h;

			if(top + h > vh - pad) top = vh - pad - h;
			if(top < pad) top = pad;

			panel.style.top = top + 'px';
		}

		function filter(term) {
			term = (term || '').toLowerCase().replace(/^fa-/, '').trim();
			results.innerHTML = '';
			if(!icons) return;

			var max = config().max || 240;
			var shown = 0, total = 0, frag = document.createDocumentFragment();

			for(var i = 0; i < icons.length; i++) {
				var name = icons[i];
				if(term && name.indexOf(term) === -1) continue;
				total++;
				if(shown >= max) continue;
				var b = el('button', 'fap-pick__icon');
				b.type = 'button';
				b.title = name;
				b.setAttribute('data-icon', name);
				var ic = el('i');
				ic.className = 'fa ' + name;
				b.appendChild(ic);
				frag.appendChild(b);
				shown++;
			}

			results.appendChild(frag);

			if(!total) status.textContent = labels.none || 'No icons match';
			else if(total > shown) status.textContent = (labels.more || '%1$d of %2$d shown')
				.replace('%1$d', shown).replace('%2$d', total);
			else status.textContent = total + '';

			place();
		}

		function show() {

			if(!panel) build();
			if(open && open !== api) open.close();
			open = api;

			root.classList.add('fap-pick--open');
			panel.classList.add('fap-pick__panel--open');
			status.textContent = labels.loading || 'Loading icons…';
			place();

			loadIcons().then(function() {
				search.value = '';
				filter('');
				place();
				search.focus();
			}).catch(function(err) {
				// say which URL and what went wrong: a bare "could not load"
				// leaves no way to tell a missing config from a 404
				status.textContent = (labels.failed || 'Could not load the icon list') + ' — ' + err.message;
				place();
				if(window.console) console.error('InputfieldFontAwesomePro:', err);
			});
		}

		function close() {
			root.classList.remove('fap-pick--open');
			if(panel) panel.classList.remove('fap-pick__panel--open');
			if(open === api) open = null;
		}

		var api = {
			root: root,
			input: input,
			browse: browse,
			paint: paint,
			place: place,
			close: close,
			isOpen: function() { return root.classList.contains('fap-pick--open'); },
			holds: function(node) { return root.contains(node) || (panel && panel.contains(node)); },
			toggle: function() { this.isOpen() ? close() : show(); },
			// a repeater item can be removed while its panel is showing, which
			// would otherwise leave the panel behind with nothing to return to
			orphaned: function() { return !root.isConnected; },
			destroy: function() {
				close();
				if(panel && panel.parentNode) panel.parentNode.removeChild(panel);
				panel = null;
			}
		};

		return api;
	}

	/**
	 * The picker for a field, made on first use
	 */
	function pickerFor(root) {
		if(!root._fapPicker) {
			if(!root.querySelector('.fap-pick__input') || !root.querySelector('[data-fap-browse]')) return null;
			root._fapPicker = Picker(root);
		}
		return root._fapPicker;
	}

	// ------------------------------------------------------------- delegation

	document.addEventListener('click', function(e) {

		var browse = e.target.closest('[data-fap-browse]');
		if(browse) {
			var root = browse.closest('[data-fap-pick]');
			var picker = root && pickerFor(root);
			if(picker) picker.toggle();
			return;
		}

		// a click anywhere else closes the open panel, unless it landed inside
		// the panel itself — which now lives in the body, not in the field
		if(open && !open.holds(e.target)) open.close();
	});

	document.addEventListener('input', function(e) {
		var input = e.target.closest('.fap-pick__input');
		if(!input) return;
		var root = input.closest('[data-fap-pick]');
		var picker = root && pickerFor(root);
		if(picker) picker.paint();
	});

	document.addEventListener('keydown', function(e) {
		if(e.key !== 'Escape' || !open) return;
		var picker = open;
		picker.close();
		if(picker.browse) picker.browse.focus();
	});

	// a fixed panel does not travel with the page, so it is put back in place
	// on anything that moves the input under it
	function reposition() {
		if(!open) return;
		if(open.orphaned()) { open.destroy(); open = null; return; }
		open.place();
	}

	window.addEventListener('scroll', reposition, true);
	window.addEventListener('resize', reposition);

})();
