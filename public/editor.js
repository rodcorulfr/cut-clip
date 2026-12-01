'use strict';

const CutClipEditor = (() => {
  const presets = {
    'top-left': { x: .02, y: .03, w: .28, h: .28 },
    'top-right': { x: .70, y: .03, w: .28, h: .28 },
    'bottom-left': { x: .02, y: .69, w: .28, h: .28 },
    'bottom-right': { x: .70, y: .69, w: .28, h: .28 },
  };
  const outputTypes = [
    ['video/mp4;codecs=avc1.420034,mp4a.40.2', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm', 'webm'],
  ];
  const LEAD_IN = 2.5;
  const platforms = {
    tiktok: { minimum: 61 },
    youtube: { maximum: 180 },
    instagram: {},
  };
  const shape = { x: 'X', y: 'Y', w: 'Largura', h: 'Altura' };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function drawCrop(context, video, crop, y, height, cover) {
    const width = context.canvas.width;
    const sx = video.videoWidth * crop.x;
    const sy = video.videoHeight * crop.y;
    const sw = video.videoWidth * crop.w;
    const sh = video.videoHeight * crop.h;
    const scale = (cover ? Math.max : Math.min)(width / sw, height / sh);
    const fittedWidth = sw * scale;
    const fittedHeight = sh * scale;
    context.save();
    context.beginPath();
    context.rect(0, y, width, height);
    context.clip();
    context.drawImage(video, sx, sy, sw, sh, (width - fittedWidth) / 2, y + (height - fittedHeight) / 2, fittedWidth, fittedHeight);
    context.restore();
  }

  function mount(container) {
    container.innerHTML = `
      <div class="editor-grid">
        <section class="panel editor-source"><div class="section-head"><h2>Vídeo de origem</h2></div>
          <label class="editor-file">Abrir vídeo local<input id="clip-file" type="file" accept="video/*,.mp4,.webm,.mov,.m4v"></label>
          <p class="editor-feedback" role="status" aria-live="polite"></p>
          <fieldset disabled class="editor-settings">
            <legend>Enquadramento</legend>
            <div class="editor-fields">
              <label>Área selecionada<select id="clip-region"><option value="camera">Webcam</option><option value="content">Conteúdo</option></select></label>
              <label>Posição da webcam<select id="clip-preset"><option value="bottom-left">Inferior esquerda</option><option value="bottom-right">Inferior direita</option><option value="top-left">Superior esquerda</option><option value="top-right">Superior direita</option></select></label>
            </div>
            <p>Arraste um retângulo no vídeo ou ajuste as medidas abaixo.</p>
            <div class="editor-frame" hidden><video preload="auto" playsinline></video><canvas class="editor-selection" aria-hidden="true"></canvas></div>
            <div class="editor-coordinates">${Object.entries(shape).map(([key, label]) => `<label>${label} (%)<input data-coordinate="${key}" type="number" min="0" max="100" step="0.1"></label>`).join('')}</div>
            <div class="editor-fields">
              <label>Início do contexto (s)<input id="clip-start" type="number" min="0" value="0" step="0.1"></label>
              <label>Fim do contexto (s)<input id="clip-end" type="number" min="0" step="0.1"></label>
              <label>Webcam na tela (%)<input id="clip-split" type="number" min="15" max="65" step="1" value="34"></label>
              <label>Conteúdo<select id="clip-fit"><option value="cover">Preencher área</option><option value="contain">Manter imagem inteira</option></select></label>
              <label>Destino<select id="clip-platform"><option value="tiktok">TikTok · Recompensas</option><option value="youtube">YouTube Shorts</option><option value="instagram">Instagram Reels</option></select></label>
            </div>
            <p id="clip-duration" aria-live="polite"></p>
          </fieldset>
        </section>
        <section class="panel editor-preview"><div class="section-head"><h2>Prévia do clipe</h2><span class="chip">9:16 · 1080 × 1920</span></div>
          <div class="editor-phone"><div class="editor-empty">Escolha um vídeo em "Vídeo de origem" para ver a prévia.</div><canvas class="editor-output" width="1080" height="1920" role="img" aria-label="Webcam em cima e conteúdo embaixo"></canvas><video class="editor-rendered" controls playsinline hidden aria-label="Clipe exportado"></video></div>
          <div class="editor-transport"><button class="editor-play" disabled>Assistir</button><input class="editor-seek" type="range" min="0" max="1" step="0.01" value="0" aria-label="Posição da reprodução" disabled><output class="editor-time">0:00</output></div>
          <div class="editor-buttons"><button class="primary editor-export" disabled>Exportar e baixar</button><a class="button editor-download" hidden>Baixar novamente</a></div>
        </section>
      </div>`;

    const find = selector => container.querySelector(selector);
    const fileInput = find('#clip-file');
    const source = find('.editor-frame video');
    const settings = find('.editor-settings');
    const emptyHint = find('.editor-empty');
    const region = find('#clip-region');
    const coordinates = [...container.querySelectorAll('[data-coordinate]')];
    const selection = find('.editor-selection');
    const output = find('.editor-output');
    const rendered = find('.editor-rendered');
    const player = find('.editor-play');
    const seek = find('.editor-seek');
    const download = find('.editor-download');
    const exportButton = find('.editor-export');
    const feedback = find('.editor-feedback');
    const trimStart = find('#clip-start');
    const trimEnd = find('#clip-end');
    const crops = { camera: { ...presets['bottom-left'] }, content: { x: 0, y: 0, w: 1, h: 1 } };
    let drag;
    let fileURL;
    let resultURL;
    let animation;
    let recording;
    let audio;
    let audioSource;
    let disposed = false;
    let ready = false;

    const note = message => { feedback.textContent = message; };
    const split = () => Math.round(output.height * clamp(Number(find('#clip-split').value) || 34, 15, 65) / 100);

    function range() {
      const context = clamp(Number(trimStart.value), 0, source.duration);
      const end = clamp(Number(trimEnd.value), 0, source.duration);
      if (!trimStart.value || !trimEnd.value || end - context < .0999) return null;
      const start = Math.max(0, context - LEAD_IN);
      return { start, end, lead: context - start, duration: end - start };
    }

    const seconds = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

    function durationProblem(bounds) {
      if (!bounds) return 'Marque o início e o fim do contexto.';
      if (bounds.lead < 2) return 'A origem precisa de pelo menos 2 s antes do início do contexto.';
      const rule = platforms[find('#clip-platform').value];
      if (rule.minimum && bounds.duration < rule.minimum) return 'Selecione mais contexto na origem para chegar a 61 s.';
      if (rule.maximum && bounds.duration > rule.maximum) return 'A duração ultrapassa o limite de 180 s dos Shorts.';
      return '';
    }

    function updateDuration() {
      const bounds = range();
      const info = bounds ? `${seconds.format(bounds.duration)} s de clipe · ${seconds.format(bounds.lead)} s antes do contexto.` : '';
      const problem = durationProblem(bounds);
      find('#clip-duration').textContent = [info, problem].filter(Boolean).join(' ');
      exportButton.disabled = !ready || Boolean(recording) || Boolean(problem);
    }

    function paint() {
      const context = output.getContext('2d', { alpha: false });
      context.fillStyle = '#090a0d';
      context.fillRect(0, 0, output.width, output.height);
      if (source.readyState < 2 || !ready) return;
      const cut = split();
      drawCrop(context, source, crops.camera, 0, cut, false);
      drawCrop(context, source, crops.content, cut, output.height - cut, find('#clip-fit').value === 'cover');
    }

    function showCrops() {
      if (!ready) return;
      const context = selection.getContext('2d');
      const regionWidth = selection.width;
      const regionHeight = selection.height;
      context.clearRect(0, 0, regionWidth, regionHeight);
      for (const [key, crop] of Object.entries(crops)) {
        context.strokeStyle = key === 'camera' ? '#d2fa70' : '#b7a4fb';
        context.lineWidth = (key === region.value ? 4 : 2) * regionWidth / 600;
        context.strokeRect(crop.x * regionWidth + 2, crop.y * regionHeight + 2, crop.w * regionWidth - 4, crop.h * regionHeight - 4);
      }
      coordinates.forEach(input => {
        const value = crops[region.value][input.dataset.coordinate];
        input.value = Math.round(value * 1000) / 10;
      });
    }

    function showDraft() {
      rendered.pause();
      rendered.hidden = true;
      output.hidden = false;
    }

    function drawPlayback() {
      cancelAnimationFrame(animation);
      paint();
      seek.value = source.currentTime;
      const wholeSeconds = Math.floor(source.currentTime);
      find('.editor-time').value = `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`;
      const bounds = range();
      if (source.ended || !bounds || source.currentTime >= bounds.end) {
        source.pause();
        if (recording?.recorder.state === 'recording') recording.recorder.stop();
      }
      if (!source.paused) animation = requestAnimationFrame(drawPlayback);
    }

    function releaseResult() {
      rendered.removeAttribute('src');
      rendered.load();
      if (resultURL) URL.revokeObjectURL(resultURL);
      resultURL = undefined;
      download.hidden = true;
      showDraft();
    }

    function setReady(value) {
      ready = value;
      settings.disabled = !ready || Boolean(recording);
      if (emptyHint) emptyHint.hidden = ready;
      player.disabled = seek.disabled = !ready || Boolean(recording);
      exportButton.disabled = !ready || Boolean(recording);
      if (ready) updateDuration();
    }

    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      if (!file) return;
      source.pause();
      setReady(false);
      find('.editor-frame').hidden = true;
      releaseResult();
      if (fileURL) URL.revokeObjectURL(fileURL);
      fileURL = URL.createObjectURL(file);
      source.src = fileURL;
      note('Carregando o vídeo…');
    });

    source.addEventListener('loadeddata', () => {
      if (!Number.isFinite(source.duration) || source.duration < .1 || !source.videoWidth) {
        note('Selecione um arquivo de vídeo com duração válida.');
        return;
      }
      selection.width = source.videoWidth;
      selection.height = source.videoHeight;
      const length = Math.floor(source.duration * 1000) / 1000;
      trimStart.value = seek.value = 0;
      trimEnd.value = trimStart.max = trimEnd.max = seek.max = length;
      find('.editor-frame').hidden = false;
      setReady(true);
      showCrops();
      paint();
      note(fileInput.files[0]?.name ?? 'Vídeo pronto.');
    });
    source.addEventListener('error', () => { if (!disposed) note('O navegador não conseguiu abrir este vídeo. Tente um MP4 ou WebM compatível.'); });
    source.addEventListener('seeked', drawPlayback);
    source.addEventListener('play', () => {
      player.textContent = 'Pausar';
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(drawPlayback);
    });
    source.addEventListener('pause', () => {
      player.textContent = 'Assistir';
      cancelAnimationFrame(animation);
      if (source.ended && recording?.recorder.state === 'recording') recording.recorder.stop();
    });

    function point(event) {
      const box = selection.getBoundingClientRect();
      return { x: clamp((event.clientX - box.x) / box.width, 0, 1), y: clamp((event.clientY - box.y) / box.height, 0, 1) };
    }

    selection.addEventListener('pointerdown', event => {
      if (!ready || recording || event.button !== 0) return;
      selection.setPointerCapture(event.pointerId);
      drag = point(event);
    });
    selection.addEventListener('pointermove', event => {
      if (!drag || !selection.hasPointerCapture(event.pointerId)) return;
      const end = point(event);
      const w = Math.abs(end.x - drag.x);
      const h = Math.abs(end.y - drag.y);
      if (w < .03 || h < .03) return;
      crops[region.value] = { x: Math.min(drag.x, end.x), y: Math.min(drag.y, end.y), w, h };
      showDraft();
      showCrops();
      paint();
    });
    selection.addEventListener('lostpointercapture', () => { drag = undefined; });
    region.addEventListener('change', showCrops);
    find('#clip-preset').addEventListener('change', event => {
      crops.camera = { ...presets[event.target.value] };
      region.value = 'camera';
      showDraft();
      showCrops();
      paint();
    });
    coordinates.forEach(input => input.addEventListener('change', () => {
      const crop = crops[region.value];
      const key = input.dataset.coordinate;
      const value = Number(input.value) / 100;
      if (key === 'x') crop.x = clamp(value, 0, 1 - crop.w);
      if (key === 'y') crop.y = clamp(value, 0, 1 - crop.h);
      if (key === 'w') crop.w = clamp(value, .03, 1 - crop.x);
      if (key === 'h') crop.h = clamp(value, .03, 1 - crop.y);
      showDraft();
      showCrops();
      paint();
    }));
    for (const selector of ['#clip-fit', '#clip-split', '#clip-start', '#clip-end', '#clip-platform']) {
      find(selector).addEventListener('change', () => {
        showDraft();
        updateDuration();
        paint();
      });
    }
    seek.addEventListener('input', () => {
      showDraft();
      source.currentTime = Number(seek.value);
    });
    player.addEventListener('click', async () => {
      const bounds = range();
      if (!bounds) return note('O fim precisa estar pelo menos 0,1 s depois do início.');
      showDraft();
      if (!source.paused) return source.pause();
      if (source.currentTime >= bounds.end || source.currentTime < bounds.start) source.currentTime = bounds.start;
      try {
        if (audio) await audio.resume();
        await source.play();
      } catch { note('Não foi possível iniciar a reprodução.'); }
    });

    function rewind(start) {
      if (Math.abs(source.currentTime - start) < .001 && !source.seeking) return Promise.resolve();
      return new Promise(resolve => {
        source.addEventListener('seeked', resolve, { once: true });
        source.currentTime = start;
      });
    }

    function finishExport(job) {
      job.stream.getTracks().forEach(track => track.stop());
      audioSource.disconnect(job.audioDestination);
      recording = undefined;
      if (disposed) return;
      setReady(true);
      fileInput.disabled = false;
      if (job.failed || !job.chunks.length) return note('O navegador não conseguiu concluir a exportação.');
      const actualType = job.recorder.mimeType || job.type;
      const extension = actualType.startsWith('video/mp4') ? 'mp4' : 'webm';
      resultURL = URL.createObjectURL(new Blob(job.chunks, { type: actualType.split(';')[0] }));
      const original = fileInput.files[0].name.replace(/\.[^.]+$/, '');
      download.href = resultURL;
      download.download = `${original}-vertical.${extension}`;
      download.hidden = false;
      rendered.src = resultURL;
      rendered.hidden = false;
      output.hidden = true;
      note(`Clipe exportado em ${extension.toUpperCase()}. Você pode assistir ao arquivo abaixo.`);
      download.click();
    }

    exportButton.addEventListener('click', async () => {
      const bounds = range();
      const problem = durationProblem(bounds);
      if (problem) return note(problem);
      const format = typeof MediaRecorder !== 'undefined' && outputTypes.find(([type]) => MediaRecorder.isTypeSupported(type));
      if (!format || !output.captureStream || typeof AudioContext === 'undefined') return note('Este navegador não oferece exportação de vídeo. Abra o Cut Clip no Edge ou Chrome.');
      source.pause();
      releaseResult();
      fileInput.disabled = true;
      settings.disabled = player.disabled = seek.disabled = exportButton.disabled = true;
      let stream;
      let audioDestination;
      try {
        if (!audio) {
          audio = new AudioContext();
          audioSource = audio.createMediaElementSource(source);
          audioSource.connect(audio.destination);
        }
        await audio.resume();
        await rewind(bounds.start);
        if (disposed) return;
        paint();
        stream = output.captureStream(30);
        audioDestination = audio.createMediaStreamDestination();
        audioSource.connect(audioDestination);
        audioDestination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
        const [type] = format;
        const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 7000000 });
        const job = { stream, audioDestination, recorder, type, chunks: [], failed: false };
        recording = job;
        recorder.ondataavailable = event => { if (event.data.size) job.chunks.push(event.data); };
        recorder.onstop = () => finishExport(job);
        recorder.onerror = () => { job.failed = true; source.pause(); };
        recorder.start(1000);
        note('Exportando em tempo real. Mantenha esta tela aberta até concluir.');
        await source.play();
      } catch {
        if (recording?.recorder.state === 'recording') {
          recording.failed = true;
          recording.recorder.stop();
          return;
        }
        stream?.getTracks().forEach(track => track.stop());
        if (audioDestination) audioSource.disconnect(audioDestination);
        recording = undefined;
        if (disposed) return;
        fileInput.disabled = false;
        setReady(true);
        note('Não foi possível exportar este vídeo neste navegador.');
      }
    });

    paint();
    return () => {
      disposed = true;
      source.pause();
      rendered.pause();
      cancelAnimationFrame(animation);
      if (recording?.recorder.state === 'recording') recording.recorder.stop();
      if (fileURL) URL.revokeObjectURL(fileURL);
      if (resultURL) URL.revokeObjectURL(resultURL);
      if (audio && audio.state !== 'closed') void audio.close();
    };
  }

  return { mount };
})();
