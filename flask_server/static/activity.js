const chartForm = document.querySelector('.chart-filters');
const chartResult = document.querySelector('#chart-result');
const chartStatus = document.querySelector('.chart-status');
const presets = document.querySelectorAll('.presets button');
const {start, end, user} = chartForm.elements;
let pendingChart;

function presetStart(period) {
    if (period === 'month') return chartForm.dataset.month;
    const first = new Date(chartForm.dataset.today + 'T00:00:00Z');
    first.setUTCDate(first.getUTCDate() - Number(period) + 1);
    return first.toISOString().slice(0, 10);
}

for (const button of presets) {
    button.addEventListener('click', () => {
        start.value = presetStart(button.dataset.days);
        end.value = chartForm.dataset.today;
        end.setCustomValidity('');
        chartForm.requestSubmit();
    });
}

chartForm.addEventListener('input', () => end.setCustomValidity(''));
chartForm.addEventListener('submit', async event => {
    event.preventDefault();
    end.setCustomValidity(start.value > end.value ? 'Конец периода должен быть не раньше начала.' : '');
    if (!chartForm.reportValidity()) return;

    pendingChart?.abort();
    const controller = new AbortController();
    pendingChart = controller;
    const selection = new URLSearchParams(new FormData(chartForm));
    const label = user.selectedOptions[0].textContent;
    chartStatus.classList.remove('sr-only');
    chartStatus.textContent = 'Обновляем диаграмму…';
    chartResult.setAttribute('aria-busy', 'true');
    try {
        const response = await fetch(chartForm.action + '?' + selection, {signal: controller.signal});
        if (!response.ok) throw new Error('chart');
        const html = await response.text();
        if (controller.signal.aborted) return;
        chartResult.innerHTML = html;
        chartResult.querySelector('.chart-scope').textContent = label;
        for (const button of presets) {
            const active = selection.get('start') === presetStart(button.dataset.days)
                && selection.get('end') === chartForm.dataset.today;
            button.setAttribute('aria-pressed', String(active));
        }
        chartStatus.textContent = '';
        chartStatus.classList.add('sr-only');
        chartStatus.textContent = 'Диаграмма обновлена. ' + label + '. Сообщений: ' + chartResult.querySelector('strong').textContent;
    } catch (error) {
        if (controller.signal.aborted) return;
        chartStatus.textContent = 'Не удалось загрузить данные. Попробуйте ещё раз.';
    } finally {
        if (!controller.signal.aborted) chartResult.removeAttribute('aria-busy');
    }
});
