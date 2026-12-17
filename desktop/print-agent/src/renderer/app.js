(() => {
  const api = window.printAgent;

  const els = {
    statusBadge: document.getElementById('status-badge'),
    storeName: document.getElementById('store-name'),
    socketStatus: document.getElementById('socket-status'),
    printedCount: document.getElementById('printed-count'),
    lastSync: document.getElementById('last-sync'),
    statusError: document.getElementById('status-error'),
    apiUrl: document.getElementById('api-url'),
    agentKey: document.getElementById('agent-key'),
    printerMode: document.getElementById('printer-mode'),
    printerName: document.getElementById('printer-name'),
    printerNameManual: document.getElementById('printer-name-manual'),
    windowsPrinterGroup: document.getElementById('windows-printer-group'),
    tcpPrinterGroup: document.getElementById('tcp-printer-group'),
    networkHost: document.getElementById('network-host'),
    networkPort: document.getElementById('network-port'),
    btnDiscoverNetwork: document.getElementById('btn-discover-network'),
    networkFeedback: document.getElementById('network-feedback'),
    autoStart: document.getElementById('auto-start'),
    orderSoundEnabled: document.getElementById('order-sound-enabled'),
    btnTestSound: document.getElementById('btn-test-sound'),
    soundFeedback: document.getElementById('sound-feedback'),
    btnSync: document.getElementById('btn-sync'),
    btnPause: document.getElementById('btn-pause'),
    btnTestPrint: document.getElementById('btn-test-print'),
    btnTestConn: document.getElementById('btn-test-conn'),
    btnRefreshPrinters: document.getElementById('btn-refresh-printers'),
    btnSave: document.getElementById('btn-save'),
    connFeedback: document.getElementById('conn-feedback'),
    saveFeedback: document.getElementById('save-feedback'),
    logList: document.getElementById('log-list'),
  };

  let currentPaused = false;

  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function updatePrinterModeVisibility() {
    const isTcp = els.printerMode.value === 'NETWORK_TCP';
    els.windowsPrinterGroup.classList.toggle('hidden', isTcp);
    els.tcpPrinterGroup.classList.toggle('hidden', !isTcp);
  }

  function renderPrinters(printers, selected) {
    els.printerName.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent =
      printers.length > 0 ? 'Selecione uma impressora...' : 'Nenhuma impressora encontrada';
    els.printerName.appendChild(placeholder);

    const list = [...printers];
    if (selected && !list.includes(selected)) {
      list.unshift(selected);
    }
    for (const name of list) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      els.printerName.appendChild(opt);
    }
    els.printerName.value = selected || '';
    els.printerNameManual.value = selected || '';
  }

  function renderStatus(status) {
    els.storeName.textContent = status.storeName || '—';
    els.socketStatus.textContent = status.socketConnected ? 'Conectado' : 'Aguardando / Polling';
    els.printedCount.textContent = String(status.printedCount || 0);
    els.lastSync.textContent = formatTime(status.lastSyncAt);

    const badgeMap = {
      CONNECTED: ['Conectado', 'badge-success'],
      CONNECTING: ['Conectando...', 'badge-warn'],
      PAUSED: ['Pausado', 'badge-warn'],
      ERROR: ['Com erro', 'badge-error'],
      UNCONFIGURED: ['Não configurado', 'badge-neutral'],
    };
    const [text, cls] = badgeMap[status.state] || ['Desconhecido', 'badge-neutral'];
    els.statusBadge.textContent = text;
    els.statusBadge.className = `badge ${cls}`;

    currentPaused = status.state === 'PAUSED';
    els.btnPause.textContent = currentPaused ? 'Retomar' : 'Pausar';

    if (status.lastError) {
      els.statusError.textContent = status.lastError;
      els.statusError.classList.remove('hidden');
    } else {
      els.statusError.classList.add('hidden');
    }
  }

  function renderLogs(logs) {
    els.logList.innerHTML = '';
    if (!logs || logs.length === 0) {
      const li = document.createElement('li');
      li.className = 'log-item';
      li.textContent = 'Nenhum evento registrado ainda.';
      els.logList.appendChild(li);
      return;
    }
    for (const entry of logs.slice(0, 40)) {
      const li = document.createElement('li');
      li.className = `log-item ${entry.level}`;
      const time = document.createElement('span');
      time.className = 'log-time';
      time.textContent = formatTime(entry.at);
      li.appendChild(time);
      li.appendChild(document.createTextNode(entry.message));
      els.logList.appendChild(li);
    }
  }

  function readFormConfig() {
    const chosenPrinter =
      (els.printerNameManual.value || '').trim() || (els.printerName.value || '').trim();
    return {
      apiUrl: els.apiUrl.value.trim(),
      agentKey: els.agentKey.value.trim(),
      printerMode: els.printerMode.value,
      printerName: chosenPrinter,
      networkHost: els.networkHost.value.trim(),
      networkPort: Number(els.networkPort.value) || 9100,
      autoStart: els.autoStart.checked,
      paused: currentPaused,
      orderSoundEnabled: els.orderSoundEnabled.checked,
    };
  }

  function setFeedback(el, text, kind) {
    el.textContent = text;
    el.className = `inline-feedback ${kind || ''}`;
  }

  let logsBuffer = [];

  async function init() {
    const state = await api.getState();
    els.apiUrl.value = state.config.apiUrl || '';
    els.agentKey.value = state.config.agentKey || '';
    els.printerMode.value = state.config.printerMode || 'WINDOWS_RAW';
    els.networkHost.value = state.config.networkHost || '';
    els.networkPort.value = String(state.config.networkPort || 9100);
    els.autoStart.checked = Boolean(state.config.autoStart);
    els.orderSoundEnabled.checked = state.config.orderSoundEnabled;
    currentPaused = Boolean(state.config.paused);

    renderPrinters(state.printers, state.config.printerName);
    updatePrinterModeVisibility();
    renderStatus(state.status);
    logsBuffer = state.logs || [];
    renderLogs(logsBuffer);

    api.onStatus((status) => renderStatus(status));
    api.onLog((entry) => {
      logsBuffer.unshift(entry);
      if (logsBuffer.length > 60) logsBuffer.length = 60;
      renderLogs(logsBuffer);
    });
  }

  els.printerMode.addEventListener('change', updatePrinterModeVisibility);

  els.printerName.addEventListener('change', () => {
    if (els.printerName.value) {
      els.printerNameManual.value = els.printerName.value;
    }
  });

  els.btnRefreshPrinters.addEventListener('click', async () => {
    const selected = els.printerNameManual.value.trim() || els.printerName.value;
    const printers = await api.listPrinters();
    renderPrinters(printers, selected);
  });

  els.btnDiscoverNetwork.addEventListener('click', async () => {
    const port = Number(els.networkPort.value) || 9100;
    els.btnDiscoverNetwork.disabled = true;
    setFeedback(els.networkFeedback, `Procurando impressoras na porta ${port}...`, '');
    try {
      const ips = await api.discoverNetworkPrinters(port);
      if (ips.length > 0) {
        els.networkHost.value = ips[0];
        setFeedback(
          els.networkFeedback,
          ips.length === 1
            ? `Encontrada: ${ips[0]}`
            : `Encontradas: ${ips.join(', ')} (primeira preenchida)`,
          'ok',
        );
      } else {
        setFeedback(
          els.networkFeedback,
          `Nenhuma impressora respondeu na porta ${port} nesta rede.`,
          'err',
        );
      }
    } catch (error) {
      setFeedback(els.networkFeedback, String(error), 'err');
    } finally {
      els.btnDiscoverNetwork.disabled = false;
    }
  });

  els.btnTestConn.addEventListener('click', async () => {
    setFeedback(els.connFeedback, 'Testando...', '');
    const res = await api.testConnection({
      apiUrl: els.apiUrl.value.trim(),
      agentKey: els.agentKey.value.trim(),
    });
    if (res.ok) {
      setFeedback(els.connFeedback, `OK! Loja: ${res.storeName}`, 'ok');
    } else {
      setFeedback(els.connFeedback, res.error || 'Falha na validação', 'err');
    }
  });

  els.btnSave.addEventListener('click', async () => {
    setFeedback(els.saveFeedback, 'Salvando...', '');
    try {
      await api.saveConfig(readFormConfig());
      setFeedback(els.saveFeedback, 'Configuração salva e conexão iniciada.', 'ok');
    } catch (error) {
      setFeedback(els.saveFeedback, String(error), 'err');
    }
  });

  els.btnTestPrint.addEventListener('click', async () => {
    setFeedback(els.saveFeedback, 'Enviando teste...', '');
    const res = await api.testPrint(readFormConfig());
    if (res.ok) {
      setFeedback(els.saveFeedback, 'Comanda de teste enviada para a impressora.', 'ok');
    } else {
      setFeedback(els.saveFeedback, res.error || 'Falha ao imprimir teste.', 'err');
    }
  });

  els.btnTestSound.addEventListener('click', async () => {
    els.btnTestSound.disabled = true;
    setFeedback(els.soundFeedback, 'Tocando dois bipes…', '');
    try {
      const result = await api.testSound();
      if (result.ok) {
        setFeedback(els.soundFeedback, 'Teste concluído.', 'ok');
      } else {
        setFeedback(els.soundFeedback, 'Falha ao tocar o som no Windows.', 'err');
      }
    } catch {
      setFeedback(els.soundFeedback, 'Falha ao tocar o som no Windows.', 'err');
    } finally {
      els.btnTestSound.disabled = false;
    }
  });

  els.btnPause.addEventListener('click', async () => {
    const res = await api.togglePause();
    currentPaused = res.paused;
    els.btnPause.textContent = currentPaused ? 'Retomar' : 'Pausar';
  });

  els.btnSync.addEventListener('click', async () => {
    await api.syncNow();
  });

  void init();
})();
