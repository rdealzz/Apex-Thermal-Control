/* ============================================================
   Apex Thermal Control — modo exposicao
   ------------------------------------------------------------
   Para o estande: a plataforma se apresenta sozinha, sem
   ninguem precisar explicar. Carrega a coleta, calibra, treina
   e percorre as abas em loop, com uma legenda grande dizendo o
   que cada tela mostra. A rolagem anda devagar para o conteudo
   abaixo da dobra tambem aparecer.

   Liga por  index.html?expo  ou pela paleta (Ctrl+K, "exposicao").
   Qualquer clique ou tecla pausa; 30 s sem mexer, ele retoma.
   F alterna a tela cheia. Esc sai.

   A coleta continua sendo a simulada: a etiqueta "coleta
   simulada" fica na legenda, pequena, em todas as telas.
   ============================================================ */
(function (ATC) {
  'use strict';

  var IDLE_RESUME = 30000;          /* ms parado ate retomar */
  var ex = null;                     /* estado enquanto o modo esta ligado */

  function $(s) { return document.querySelector(s); }
  function br(v, d) {
    return isFinite(v) ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
  }
  function S() { return ATC.App.state(); }

  /* ---------- roteiro ----------
     Cada passo: aba, duracao, preparo (o que rodar antes) e a
     legenda. A legenda e uma funcao para poder citar os numeros
     da coleta que esta na tela.                                 */
  var STEPS = [
    {
      tab: 'painel', dur: 26000, play: true,
      prep: function (A) { A.loadDemo('nominal'); A.calibrate(); },
      title: 'Monitoramento do sistema de arrefecimento',
      text: function (s) {
        return '30 minutos de rodagem (cidade, rodovia e congestionamento) no formato que o scanner OBD-II e os dois sensores das mangueiras do radiador gravam. ' +
          'O líquido ficou em média a ' + br(s.sum && s.sum.ectMean, 1) + ' °C e o radiador rejeitou em média ' +
          br(s.sum && s.sum.qMean / 1000, 1) + ' kW.';
      }
    },
    {
      tab: 'entenda', dur: 30000,
      title: 'Como o cálculo funciona',
      text: function () {
        return 'O radiador é um trocador de calor de escoamento cruzado. Pelo balanço de energia (Q = ṁ·cp·ΔT) e pelo método efetividade–NTU, ' +
          'a plataforma descobre quanto calor ele está tirando do motor e quanto ainda poderia tirar.';
      }
    },
    {
      tab: 'analise', dur: 30000,
      title: 'Análise térmica: efetividade e UA',
      text: function (s) {
        var m = s.sum || {};
        return 'Efetividade média ε = ' + br(m.epsMean, 2) + ' (radiadores automotivos ficam entre 0,40 e 0,70), NTU ' + br(m.ntuMean, 2) +
          ' e UA ' + br(m.uaMean, 0) + ' W/K. Esta coleta, com o radiador em bom estado, vira a linha de base do índice de saúde.';
      }
    },
    {
      tab: 'painel', dur: 24000, play: true,
      prep: function (A) { A.loadDemo('degradado'); },
      title: 'O mesmo trajeto com o radiador obstruído',
      text: function (s) {
        var m = s.sum || {};
        return 'Aletas sujas e ventilador fraco: a temperatura chega a ' + br(m.ectMax, 1) + ' °C e o índice de saúde cai para ' +
          br(m.healthMean * 100, 0) + ' % do radiador novo. É a falha que hoje só aparece quando o carro já ferveu.';
      }
    },
    {
      tab: 'ia', dur: 26000,
      prep: function (A) { A.train(); },
      title: 'Previsão da temperatura com IA',
      text: function (s) {
        var mae = s.fit && s.fit.test ? s.fit.test.mae : NaN;
        return 'Um modelo híbrido (física + regressão) prevê a temperatura do líquido 5 minutos à frente, aqui no trajeto com o radiador obstruído. ' +
          'Em dados que ele não viu no treino, errou em média ' + br(mae, 2) + ' °C' +
          (mae <= 2 ? ', dentro da meta do projeto (até 2 °C).' : ' — a meta do projeto é chegar a 2 °C.');
      }
    },
    {
      tab: 'alertas', dur: 26000,
      prep: function (A) { if (!(A.state().fit && A.state().fit.ok)) A.train(); A.alerts(); },
      title: 'Alertas preditivos',
      text: function (s) {
        var a = s.alerts, p = s.params || {};
        if (a && isFinite(a.leadMean)) {
          return 'A previsão avisou que o limite crítico ia ser atingido com ' + br(a.leadMean / 60, 1) +
            ' minutos de antecedência — tempo para ligar o ventilador antes, ou parar o carro com segurança.';
        }
        /* sem cruzamento do limite critico a tela diz isso; a legenda
           nao pode prometer uma antecedencia que ela nao mostra      */
        return 'Com o radiador obstruído o líquido passa da faixa de atenção (' + br(p.tWarn, 0) + ' °C) e a previsão (tracejada) acompanha a subida. ' +
          'O alerta crítico dispara quando a temperatura prevista passa de ' + br(p.tCrit, 0) + ' °C; nesta coleta ela parou em ' +
          br(s.sum && s.sum.ectMax, 1) + ' °C.';
      }
    },
    {
      tab: 'relatorio', dur: 24000,
      title: 'Relatório técnico',
      text: function () {
        return 'Tudo vira um relatório com a memória de cálculo, os critérios de aprovação e os gráficos, exportável em PDF, CSV e JSON. ' +
          'Funciona no navegador, sem instalar nada e sem enviar dados para fora.';
      }
    }
  ];

  /* ---------- legenda ---------- */
  function buildBar() {
    var bar = document.createElement('div');
    bar.className = 'expo-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML =
      '<div class="expo-prog"><span></span></div>' +
      '<div class="expo-in">' +
        '<div class="expo-idx"></div>' +
        '<div class="expo-txt"><h2></h2><p></p></div>' +
        '<div class="expo-side">' +
          '<span class="expo-tag" title="Coletas geradas pelo modelo físico da plataforma">coleta simulada</span>' +
          '<span class="expo-state"></span>' +
        '</div>' +
      '</div>';
    document.body.appendChild(bar);
    return bar;
  }

  function paintCaption() {
    var st = STEPS[ex.i];
    ex.bar.querySelector('.expo-idx').textContent = (ex.i + 1) + '/' + STEPS.length;
    ex.bar.querySelector('h2').textContent = st.title;
    var t = '';
    try { t = st.text(S()); } catch (e) { t = ''; }
    ex.bar.querySelector('p').textContent = t;
  }

  function setState(txt) { ex.bar.querySelector('.expo-state').textContent = txt; }

  /* ---------- passos ---------- */
  function runStep(i) {
    var A = ATC.App;
    ex.i = i % STEPS.length;
    var st = STEPS[ex.i];
    A.play(false);
    try { if (st.prep) st.prep(A); } catch (e) { /* um passo que falha nao para o estande */ }
    A.setTab(st.tab);
    paintCaption();
    ex.bar.classList.remove('swap'); void ex.bar.offsetWidth; ex.bar.classList.add('swap');
    if (st.play) setTimeout(function () { if (ex && !ex.paused) { var s = S(); s.cursor = 0; A.play(true); } }, 1200);
    ex.t0 = performance.now();
    ex.elapsed = 0;
    ex.dur = st.dur;
  }

  /* um laco por quadro cuida do tempo do passo, da barra de
     progresso e da rolagem lenta                              */
  function frame(now) {
    if (!ex) return;
    ex.raf = requestAnimationFrame(frame);
    if (ex.paused) return;
    var el = ex.elapsed + (now - ex.t0);
    var k = Math.min(1, el / ex.dur);
    ex.bar.querySelector('.expo-prog span').style.transform = 'scaleX(' + k + ')';

    /* rolagem: 4 s parado no topo, desce ate o fim, 3 s parado la */
    var room = document.documentElement.scrollHeight - window.innerHeight - ex.bar.offsetHeight * 0.2;
    if (room > 40) {
      var a = 4000, b = ex.dur - 3000;
      var f = el <= a ? 0 : el >= b ? 1 : (el - a) / (b - a);
      f = f * f * (3 - 2 * f);
      window.scrollTo(0, Math.round(room * f));
    }
    if (el >= ex.dur) runStep(ex.i + 1);
  }

  /* ---------- pausa por interacao ---------- */
  function pause() {
    if (!ex) return;
    if (!ex.paused) {
      ex.paused = true;
      ex.elapsed += performance.now() - ex.t0;
      ex.bar.classList.add('paused');
      ATC.App.play(false);
    }
    setState('pausado — continua sozinho em 30 s · Esc sai');
    clearTimeout(ex.idle);
    ex.idle = setTimeout(resume, IDLE_RESUME);
  }

  function resume() {
    if (!ex) return;
    ex.paused = false;
    ex.bar.classList.remove('paused');
    setState('');
    /* quem mexeu pode ter trocado de aba: recomeca o passo atual */
    runStep(ex.i);
  }

  /* setas: pula de tela e segue rodando */
  function go(i) {
    clearTimeout(ex.idle);
    ex.paused = false;
    ex.bar.classList.remove('paused');
    setState('');
    runStep(i);
  }

  function onKey(e) {
    if (!ex) return;
    if (e.key === 'Escape') { e.preventDefault(); stop(); return; }
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); fullscreen(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(ex.i + 1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(ex.i - 1 + STEPS.length); return; }
    pause();
  }
  function onTouch(e) {
    if (ex && ex.bar.contains(e.target)) return;   /* tocar na legenda nao pausa */
    pause();
  }

  function fullscreen() {
    var d = document;
    if (!d.fullscreenElement) { if (d.documentElement.requestFullscreen) d.documentElement.requestFullscreen().catch(function () {}); }
    else if (d.exitFullscreen) d.exitFullscreen();
  }

  /* a tela nao apaga no meio da feira */
  function keepAwake() {
    if (!navigator.wakeLock || !ex) return;
    navigator.wakeLock.request('screen').then(function (l) { if (ex) ex.lock = l; else l.release(); }).catch(function () {});
  }
  function onVisible() { if (ex && document.visibilityState === 'visible') keepAwake(); }

  /* ---------- ligar / desligar ---------- */
  function start() {
    if (ex || !ATC.App) return;
    if (document.documentElement.dataset.mode === 'speed' && ATC.Speed) ATC.Speed.toggle();
    document.documentElement.classList.add('expo');
    ex = { i: 0, paused: false, bar: buildBar() };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onTouch, true);
    window.addEventListener('wheel', pause, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    keepAwake();
    runStep(0);
    ex.raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (!ex) return;
    cancelAnimationFrame(ex.raf);
    clearTimeout(ex.idle);
    if (ex.lock) ex.lock.release().catch(function () {});
    ex.bar.remove();
    ex = null;
    ATC.App.play(false);
    document.documentElement.classList.remove('expo');
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onTouch, true);
    window.removeEventListener('wheel', pause);
    document.removeEventListener('visibilitychange', onVisible);
    if (/[?&]expo\b/.test(location.search) && history.replaceState) {
      history.replaceState(null, '', location.pathname + location.hash);
    }
  }

  ATC.Expo = { start: start, stop: stop, active: function () { return !!ex; } };

  /* index.html?expo liga direto: e o endereco para deixar aberto no estande */
  function boot() { if (/[?&]expo\b/.test(location.search)) setTimeout(start, 400); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})(window.ATC = window.ATC || {});
