const chartForm = document.querySelector('.chart-filters');
const chartResult = document.querySelector('#chart-result');
const chartStatus = document.querySelector('.chart-status');
const chartRetry = document.querySelector('.chart-retry');
const chartHeading = document.querySelector('#activity-heading');
const presets = document.querySelectorAll('.presets button');
const participants = document.querySelectorAll('[data-chart-user]');
const {start, end, user} = chartForm.elements;
const picker = chartForm.querySelector('.chart-user-picker');
const pickerSummary = picker.querySelector('summary');
const pickerList = picker.querySelector('ul');
let applied = new URLSearchParams({user: '', start: chartForm.dataset.month, end: chartForm.dataset.today}).toString();
let pendingChart;
let debounce;

function presetStart(period) {
    if (period === 'month') return chartForm.dataset.month;
    const first = new Date(chartForm.dataset.today + 'T00:00:00Z');
    first.setUTCDate(first.getUTCDate() - Number(period) + 1);
    return first.toISOString().slice(0, 10);
}

function showStatus(message, quiet = false) {
    chartStatus.classList.toggle('sr-only', quiet);
    chartStatus.textContent = message;
    chartRetry.hidden = true;
}

function showPoint(point) {
    const current = chartResult.querySelector('.chart-point.is-current');
    if (current === point) return;
    current?.classList.remove('is-current');
    point.classList.add('is-current');

    const breakdown = chartResult.querySelector('.chart-breakdown');
    breakdown.querySelector('.breakdown-date').textContent = point.querySelector('.day-tick').textContent;
    const counts = point.dataset.counts.split(',');
    breakdown.querySelectorAll('b').forEach((value, index) => {
        value.textContent = counts[index];
    });
}

function updateCaption(option) {
    const scope = chartResult.querySelector('.chart-scope');
    const name = option.dataset.name;
    scope.querySelector('.chart-name').textContent = name || option.textContent;
    if (!name) return;

    const avatar = scope.querySelector('.avatar');
    const photo = avatar.querySelector('img');
    avatar.querySelector('.avatar-initial').textContent = Array.from(name.slice(1))[0]?.toUpperCase() || '?';
    avatar.hidden = false;
    photo.addEventListener('load', () => { photo.hidden = false; }, {once: true});
    photo.src = option.dataset.avatar;
}

function renderChart(html, selection, option) {
    chartResult.innerHTML = html;
    updateCaption(option);
    const firstPoint = chartResult.querySelector('.chart-point');
    if (firstPoint) showPoint(firstPoint);

    for (const button of participants) {
        button.setAttribute('aria-pressed', String(button.dataset.chartUser === selection.get('user')));
    }
    for (const button of presets) {
        const active = selection.get('start') === presetStart(button.dataset.days)
            && selection.get('end') === chartForm.dataset.today;
        button.setAttribute('aria-pressed', String(active));
    }
}

function queueChartUpdate(delay = 0) {
    clearTimeout(debounce);
    const selection = new URLSearchParams(new FormData(chartForm));
    const key = selection.toString();
    if (pendingChart?.key === key) return;
    pendingChart?.controller.abort();
    pendingChart = null;
    chartResult.removeAttribute('aria-busy');

    if (!start.validity.valid || !end.validity.valid || start.value > end.value) {
        const message = start.value && end.value && start.value > end.value
            ? 'Дата окончания должна быть не раньше даты начала.'
            : 'Укажите обе даты. Последняя доступная дата — сегодня.';
        showStatus(message);
        return;
    }

    showStatus('');
    if (key === applied) return;
    const option = user.selectedOptions[0];
    if (delay) debounce = setTimeout(() => loadChart(selection, key, option), delay);
    else loadChart(selection, key, option);
}

async function loadChart(selection, key, option) {
    const controller = new AbortController();
    pendingChart = {controller, key};
    chartResult.setAttribute('aria-busy', 'true');
    showStatus('Обновляем диаграмму…', true);
    try {
        const response = await fetch(chartForm.action + '?' + key, {signal: controller.signal});
        if (!response.ok) throw new Error('Chart request failed');
        const html = await response.text();
        if (controller.signal.aborted) return;
        renderChart(html, selection, option);
        applied = key;
        const total = chartResult.querySelector('.chart-caption strong').textContent;
        showStatus('Диаграмма обновлена. ' + option.textContent + '. Сообщений: ' + total, true);
    } catch (error) {
        if (controller.signal.aborted) return;
        showStatus('Не удалось загрузить данные.');
        chartRetry.hidden = false;
    } finally {
        if (!controller.signal.aborted) {
            pendingChart = null;
            chartResult.removeAttribute('aria-busy');
        }
    }
}

for (const button of presets) {
    button.addEventListener('click', () => {
        start.value = presetStart(button.dataset.days);
        end.value = chartForm.dataset.today;
        queueChartUpdate();
    });
}

chartForm.addEventListener('submit', event => {
    event.preventDefault();
    queueChartUpdate();
});
for (const field of [start, end]) {
    field.addEventListener('input', () => queueChartUpdate(400));
    field.addEventListener('change', () => queueChartUpdate(400));
}
function pickerAvatar(option) {
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    const name = option.dataset.name;
    avatar.textContent = name ? Array.from(name.slice(1))[0]?.toUpperCase() || '?' : '👥';
    if (name) {
        const photo = document.createElement('img');
        photo.alt = '';
        photo.loading = 'lazy';
        photo.addEventListener('load', () => photo.classList.add('loaded'), {once: true});
        photo.src = option.dataset.avatar;
        avatar.append(photo);
    }
    return avatar;
}

for (const option of user.options) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.value = option.value;
    button.append(pickerAvatar(option), option.textContent);
    item.append(button);
    pickerList.append(item);
}

function syncPicker() {
    const option = user.selectedOptions[0];
    pickerSummary.replaceChildren(pickerAvatar(option), option.dataset.name || option.textContent);
    pickerSummary.setAttribute('aria-label', 'Участник: ' + option.textContent);
    for (const button of pickerList.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.value === option.value));
    }
}

pickerList.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    user.value = button.value;
    picker.open = false;
    pickerSummary.focus();
    user.dispatchEvent(new Event('change'));
});
picker.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !picker.open) return;
    picker.open = false;
    pickerSummary.focus();
});
document.addEventListener('pointerdown', event => {
    if (picker.open && !picker.contains(event.target)) picker.open = false;
});
user.addEventListener('change', () => {
    syncPicker();
    queueChartUpdate();
});
syncPicker();
picker.hidden = false;
user.hidden = true;
chartForm.querySelector('.chart-user-label').removeAttribute('for');
chartRetry.addEventListener('click', () => queueChartUpdate());

document.querySelector('.table-scroll tbody').addEventListener('click', event => {
    const button = event.target.closest('tr')?.querySelector('[data-chart-user]');
    if (!button) return;
    user.value = button.dataset.chartUser;
    user.dispatchEvent(new Event('change'));
    chartHeading.focus({preventScroll: true});
    chartHeading.closest('.activity').scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
});

for (const eventName of ['pointerover', 'focusin', 'click']) {
    chartResult.addEventListener(eventName, event => {
        const point = event.target.closest('.chart-point');
        if (!point) return;
        if (eventName !== 'pointerover') {
            chartResult.querySelector('.chart-point[tabindex="0"]').tabIndex = -1;
            point.tabIndex = 0;
        }
        showPoint(point);
    });
}
chartResult.addEventListener('keydown', event => {
    const point = event.target.closest('.chart-point');
    if (!point) return;
    const item = point.closest('li');
    const next = {
        ArrowLeft: item.previousElementSibling,
        ArrowRight: item.nextElementSibling,
        Home: item.parentElement.firstElementChild,
        End: item.parentElement.lastElementChild,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    next[event.key]?.querySelector('.chart-point').focus();
});

const firstPoint = chartResult.querySelector('.chart-point');
if (firstPoint) showPoint(firstPoint);
