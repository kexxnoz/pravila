const INDEX_URL = '../extracted_data/chunks/index.json';
const CHUNKS_BASE_URL = '../extracted_data/chunks/';
const MAX_RENDERED_ROWS = 200;

const state = {
  index: null,
  chunkFile: '',
  chunkRecords: [],
  ticket: '',
  search: '',
  sort: 'asc',
  chunkCache: new Map(),
};

const appEl = document.querySelector('#app');
const chunkFilterEl = document.querySelector('#chunk-filter');
const ticketFilterEl = document.querySelector('#ticket-filter');
const searchInputEl = document.querySelector('#search-input');
const sortOrderEl = document.querySelector('#sort-order');
const resetButtonEl = document.querySelector('#reset-button');
const summaryTextEl = document.querySelector('#summary-text');
const metricTotalEl = document.querySelector('#metric-total');
const metricTicketsEl = document.querySelector('#metric-tickets');
const metricModeEl = document.querySelector('#metric-mode');
const template = document.querySelector('#question-card-template');

function sortTickets(a, b) {
  return state.sort === 'asc' ? a - b : b - a;
}

function currentChunkMeta() {
  if (!state.index) {
    return null;
  }
  return state.index.chunks.find((chunk) => chunk.file === state.chunkFile) || null;
}

function availableTickets() {
  return [...new Set(state.chunkRecords.map((row) => row.ticket))].sort((a, b) => a - b);
}

function filteredRecords() {
  const query = state.search.trim().toLowerCase();
  return state.chunkRecords.filter((row) => {
    const byTicket = state.ticket === 'all' || String(row.ticket) === state.ticket;
    const haystack = `${row.question}\n${row.correct_answer}`.toLowerCase();
    const byQuery = !query || haystack.includes(query);
    return byTicket && byQuery;
  });
}

function groupedRecords(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.ticket)) {
      groups.set(row.ticket, []);
    }
    groups.get(row.ticket).push(row);
  }

  const tickets = [...groups.keys()].sort(sortTickets);
  return tickets.map((ticket) => ({
    ticket,
    questions: groups.get(ticket).slice().sort((a, b) => a.question_number - b.question_number),
  }));
}

function renderMetrics() {
  if (!state.index) {
    metricTotalEl.textContent = '0';
    metricTicketsEl.textContent = '0';
    metricModeEl.textContent = 'Чанки';
    return;
  }

  metricTotalEl.textContent = state.index.total_records.toLocaleString('ru-RU');
  metricTicketsEl.textContent = state.index.total_tickets.toLocaleString('ru-RU');
  metricModeEl.textContent = `Чанки по ${state.index.tickets_per_file}`;
}

function renderChunkOptions() {
  const chunks = state.index ? state.index.chunks : [];
  chunkFilterEl.innerHTML = '';

  for (const chunk of chunks) {
    const option = document.createElement('option');
    option.value = chunk.file;
    option.textContent = `${chunk.start_ticket}-${chunk.end_ticket}`;
    chunkFilterEl.append(option);
  }

  if (!chunks.length) {
    state.chunkFile = '';
    return;
  }

  const chunkExists = chunks.some((chunk) => chunk.file === state.chunkFile);
  state.chunkFile = chunkExists ? state.chunkFile : chunks[0].file;
  chunkFilterEl.value = state.chunkFile;
}

function renderTicketOptions() {
  const tickets = availableTickets();
  ticketFilterEl.innerHTML = '<option value="all">Все билеты диапазона</option>';

  for (const ticket of tickets) {
    const option = document.createElement('option');
    option.value = String(ticket);
    option.textContent = `Билет ${ticket}`;
    ticketFilterEl.append(option);
  }

  const fallbackValue = tickets.length ? String(tickets[0]) : 'all';
  state.ticket = tickets.some((ticket) => String(ticket) === state.ticket) ? state.ticket : fallbackValue;
  ticketFilterEl.value = state.ticket;
}

function createQuestionCard(row) {
  const fragment = template.content.cloneNode(true);
  fragment.querySelector('.ticket-chip').textContent = `Билет ${row.ticket}`;
  fragment.querySelector('.question-chip').textContent = `Вопрос ${row.question_number}`;
  fragment.querySelector('.question-text').textContent = row.question;
  fragment.querySelector('.answer-text').textContent = row.correct_answer;
  return fragment;
}

function renderContent() {
  const chunkMeta = currentChunkMeta();
  const rows = filteredRecords();
  const limitedRows = state.ticket === 'all' ? rows.slice(0, MAX_RENDERED_ROWS) : rows;
  const groups = groupedRecords(limitedRows);

  if (!chunkMeta) {
    appEl.innerHTML = '<div class="loading-card">Загрузка диапазона...</div>';
    summaryTextEl.textContent = 'Подготовка данных...';
    return;
  }

  if (state.ticket === 'all' && rows.length > MAX_RENDERED_ROWS) {
    summaryTextEl.textContent = `Диапазон ${chunkMeta.start_ticket}-${chunkMeta.end_ticket}. Найдено ${rows.length.toLocaleString('ru-RU')} вопросов, показаны первые ${MAX_RENDERED_ROWS}.`;
  } else {
    summaryTextEl.textContent = `Диапазон ${chunkMeta.start_ticket}-${chunkMeta.end_ticket}. Показано ${rows.length.toLocaleString('ru-RU')} вопросов из ${state.chunkRecords.length.toLocaleString('ru-RU')} в текущем файле.`;
  }

  if (!rows.length) {
    appEl.innerHTML = '<div class="empty-card">Ничего не найдено. Попробуйте выбрать другой билет, диапазон или изменить текст поиска.</div>';
    return;
  }

  appEl.innerHTML = '';
  for (const group of groups) {
    const section = document.createElement('section');
    section.className = 'ticket-section';

    const header = document.createElement('div');
    header.className = 'ticket-header';
    header.innerHTML = `
      <h2>Билет ${group.ticket}</h2>
      <div class="ticket-meta">${group.questions.length} вопросов</div>
    `;

    const grid = document.createElement('div');
    grid.className = 'question-grid';
    for (const row of group.questions) {
      grid.append(createQuestionCard(row));
    }

    section.append(header, grid);
    appEl.append(section);
  }
}

function setLoadingState(message) {
  appEl.innerHTML = `<div class="loading-card">${message}</div>`;
  summaryTextEl.textContent = message;
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

async function loadChunk(chunkFile, resetTicket = true) {
  if (!chunkFile) {
    return;
  }

  state.chunkFile = chunkFile;
  const chunkMeta = currentChunkMeta();
  const loadingLabel = chunkMeta
    ? `Загрузка диапазона ${chunkMeta.start_ticket}-${chunkMeta.end_ticket}...`
    : 'Загрузка диапазона...';

  setLoadingState(loadingLabel);

  let payload = state.chunkCache.get(chunkFile);
  if (!payload) {
    payload = await fetchJson(`${CHUNKS_BASE_URL}${chunkFile}`);
    if (!Array.isArray(payload)) {
      throw new Error('Файл чанка имеет неожиданный формат');
    }
    state.chunkCache.set(chunkFile, payload);
  }

  state.chunkRecords = payload;
  if (resetTicket) {
    state.ticket = '';
  }
  renderTicketOptions();
  renderContent();
}

function bindEvents() {
  chunkFilterEl.addEventListener('change', async () => {
    try {
      await loadChunk(chunkFilterEl.value, true);
    } catch (error) {
      showError(error);
    }
  });

  ticketFilterEl.addEventListener('change', () => {
    state.ticket = ticketFilterEl.value;
    renderContent();
  });

  searchInputEl.addEventListener('input', () => {
    state.search = searchInputEl.value;
    renderContent();
  });

  sortOrderEl.addEventListener('change', () => {
    state.sort = sortOrderEl.value;
    renderContent();
  });

  resetButtonEl.addEventListener('click', () => {
    state.search = '';
    state.sort = 'asc';
    state.ticket = '';
    searchInputEl.value = '';
    sortOrderEl.value = 'asc';
    renderTicketOptions();
    renderContent();
  });
}

function showError(error) {
  appEl.innerHTML = `
    <div class="error-card">
      Не удалось загрузить данные из <code>${INDEX_URL}</code> или файлов чанков.<br>
      Запустите локальный сервер из корня проекта, например: <code>python -m http.server 8000</code>.
      <br><br>
      Детали: <code>${String(error.message || error)}</code>
    </div>
  `;
  summaryTextEl.textContent = 'Ошибка загрузки данных.';
  metricTotalEl.textContent = '0';
  metricTicketsEl.textContent = '0';
  metricModeEl.textContent = 'Чанки';
}

async function loadData() {
  try {
    state.index = await fetchJson(INDEX_URL);
    if (!state.index || !Array.isArray(state.index.chunks)) {
      throw new Error('index.json имеет неожиданный формат');
    }

    renderMetrics();
    renderChunkOptions();
    await loadChunk(state.chunkFile, true);
  } catch (error) {
    showError(error);
  }
}

bindEvents();
loadData();
