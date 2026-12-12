// Keep physical triangle coordinates just like the overlay anchors. Axis and
// edo changes therefore retune the same path, including its repeated visits.
function progressionChord(step, intervals) {
    const { edo, intervalX, intervalZ } = intervals;
    const root = normalizeAxisDirectionValue(step.q * intervalX + step.r * intervalZ, edo);
    const offsets = getOverlayStepsForRole(step.role, intervalX, intervalZ, edo);
    const tones = offsets.map(offset => (root + offset) % edo);
    return { tones, row: [root, offsets[1], offsets[2], step.bass, step.ticks] };
}

function progressionLink(steps, intervals, hz, bpm) {
    const rows = steps.map(step => progressionChord(step, intervals).row);
    const data = [1, intervals.edo, hz, bpm, rows];
    return 'https://nickvuci.github.io/XenCore/workstation/?from=tonnetz-v1#tonnetz=' + encodeURIComponent(JSON.stringify(data));
}

function createProgression({ intervals, redraw, save }) {
    const byId = id => document.getElementById('seq-' + id);
    const list = byId('list'), bass = byId('bass'), length = byId('length');
    const tempo = byId('tempo'), root = byId('root'), open = byId('open');
    const limit = 128;
    const wrap = document.getElementById('tonnetzCanvas').parentElement;
    let composing = false, selected = -1, steps = [];
    let zoom = matchMedia('(pointer: coarse)').matches;
    function showZoom() {
        byId('zoom').hidden = !composing;
        byId('zoom').setAttribute('aria-pressed', String(zoom));
        byId('zoom').title = zoom ? 'Fit lattice' : 'Enlarge lattice';
        byId('zoom').setAttribute('aria-label', byId('zoom').title);
        byId('plus').style.display = zoom ? 'none' : '';
        if (wrap.classList.contains('seq-zoomed') === (composing && zoom)) return;
        wrap.classList.toggle('seq-zoomed', composing && zoom);
        wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2;
        wrap.scrollTop = (wrap.scrollHeight - wrap.clientHeight) / 2;
    }
    byId('zoom').onclick = () => { zoom = !zoom; showZoom(); };
    let bpm = Number(tempo.value), hz = Number(root.value);
    const snapshot = () => ({ composing, bpm, hz, steps });
    const inRange = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
    function restore(data) {
        if (!data || !Array.isArray(data.steps) || data.steps.length > limit ||
            !Number.isInteger(data.bpm) || !inRange(data.bpm, 30, 300) || !inRange(data.hz, 60, 1000) ||
            !data.steps.every(s => s && ['up', 'down'].includes(s.role) &&
                [s.q, s.r].every(n => Number.isInteger(n) && Math.abs(n) <= 10000) &&
                [0, 1, 2].includes(s.bass) && [1, 2, 3, 4, 6, 8, 16].includes(s.ticks))) return;
        composing = data.composing === true;
        steps = data.steps.map(({q, r, role, bass, ticks}) => ({q, r, role, bass, ticks}));
        selected = steps.length - 1;
        tempo.value = bpm = data.bpm;
        root.value = hz = data.hz;
    }

    function render() {
        const tuning = intervals(), current = steps[selected];
        byId('body').hidden = !composing;
        for (const el of [bass, length, byId('remove')]) el.disabled = !current;
        if (!current) {
            bass.replaceChildren(new Option('–'));
            length.value = '4';
        }
        byId('compose').setAttribute('aria-pressed', String(composing));
        byId('overlay').setAttribute('aria-pressed', String(!composing));
        byId('count').textContent = steps.length || '';
        byId('summary').textContent = tuning.edo + 'edo' + (composing && current
            ? ' · ' + steps.reduce((sum, s) => sum + s.ticks, 0) / 2 + ' beats' : '');
        byId('clear').disabled = !current;
        byId('left').disabled = selected <= 0;
        byId('right').disabled = selected >= steps.length - 1;
        list.replaceChildren();
        if (!current) list.textContent = 'Tap triangles in order. Tap again to repeat a chord.';
        steps.forEach((step, i) => {
            const { tones } = progressionChord(step, tuning);
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.role = step.role;
            button.setAttribute('aria-pressed', String(i === selected));
            const title = document.createElement('strong'), info = document.createElement('span');
            title.textContent = (step.role === 'up' ? '▲ ' : '▼ ') + tones.join(' · ');
            info.textContent = (i + 1) + '   Bass ' + tones[step.bass] + ' · ' + step.ticks / 2 + '♩';
            button.append(title, info);
            button.onclick = () => { selected = i; update(); list.children[i].focus({preventScroll:true}); };
            list.append(button);
        });
        if (current) {
            const { tones } = progressionChord(current, tuning);
            bass.replaceChildren(...tones.map((tone, i) => new Option(String(tone), String(i))));
            bass.value = current.bass;
            length.value = current.ticks;
            const item = list.children[selected];
            if (composing) {
                const left = item.offsetLeft, right = left + item.offsetWidth;
                if (left < list.scrollLeft) list.scrollLeft = left;
                if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth;
            }
        }
        open.hidden = !composing;
        const valid = tempo.value && root.value && tempo.validity.valid && root.validity.valid;
        open.setAttribute('aria-disabled', String(!current || !valid));
        if (current && valid) open.href = progressionLink(steps, tuning, Number(root.value), Number(tempo.value));
        else open.removeAttribute('href');
        byId('message').textContent = !valid ? 'Use 30–300 whole BPM and 60–1000 Hz.' :
            steps.length === limit ? '128 chords reached. Delete a chord to add another.' : '';
        showZoom();
    }

    function update() {
        render();
        redraw();
        save();
    }
    byId('compose').onclick = () => { composing = true; update(); };
    byId('overlay').onclick = () => { composing = false; update(); };
    byId('clear').onclick = () => {
        if (steps.length && confirm('Clear the entire progression?')) {
            steps = []; selected = -1; update();
        }
    };
    byId('remove').onclick = () => {
        steps.splice(selected, 1);
        selected = Math.min(selected, steps.length - 1);
        update();
    };
    function move(delta) {
        const next = selected + delta;
        if (!steps[next]) return;
        [steps[next], steps[selected]] = [steps[selected], steps[next]];
        selected = next;
        update();
    }
    byId('left').onclick = () => move(-1);
    byId('right').onclick = () => move(1);
    bass.onchange = () => { steps[selected].bass = Number(bass.value); update(); };
    length.onchange = () => { steps[selected].ticks = Number(length.value); update(); };
    for (const input of [tempo, root]) input.oninput = () => {
        if (tempo.value && tempo.validity.valid) bpm = Number(tempo.value);
        if (root.value && root.validity.valid) hz = Number(root.value);
        render();
        save();
    };

    function append(q, r, role) {
        if (steps.length >= limit) return;
        steps.push({ q, r, role, bass: 0, ticks: steps.at(-1)?.ticks ?? 4 });
        selected = steps.length - 1;
        update();
    }
    function paint(ctx, size) {
        if (!composing) return;
        const seen = new Set();
        // Show the selected visit on top. All visits remain in the sequence.
        const order = steps.map((_, i) => i).reverse();
        if (selected >= 0) order.unshift(selected);
        for (const i of order) {
            const {q, r, role} = steps[i], key = [q,r,role].join('/');
            if (seen.has(key)) continue;
            seen.add(key);
            const up = role === 'up';
            const a = qrToPixel(q, r, size), b = qrToPixel(q + 1, r, size);
            const c = qrToPixel(up ? q + 1 : q, up ? r - 1 : r + 1, size);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.closePath();
            ctx.fillStyle = up ? '#f45855' : '#3583ee';
            ctx.globalAlpha = i === selected ? .62 : .28;
            ctx.fill();
            ctx.globalAlpha = 1;
            if (i === selected) {
                ctx.strokeStyle = '#142644'; ctx.lineWidth = size * .045; ctx.stroke();
            }
            const x = (a.x + b.x) / 2, y = (2*a.y + c.y) / 3;
            ctx.fillStyle = '#132337';
            ctx.beginPath(); ctx.arc(x, y, size * .15, 0, 2*Math.PI); ctx.fill();
            ctx.fillStyle = 'white';
            ctx.font = 'bold ' + size * (i >= 99 ? .13 : .18) + 'px system-ui';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), x, y);
            ctx.restore();
        }
    }
    return { snapshot, restore, render, paint, append, active: () => composing };
}
