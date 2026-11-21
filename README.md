# GOAT · Avaliador de Potencial

App web que escaneia o rosto e gera um **Relatório Facial**: nota de **Atratividade**, **Potencial**
(onde você chega seguindo o plano) e uma **Análise Técnica** com Maxilar, Masculinidade/Feminilidade,
Pele, Maçãs do rosto, Olhos e Cabelo — além de Simetria, Harmonia, formato do rosto e um plano de ação.

- **100% no aparelho**: a foto nunca sai do celular. A IA (MediaPipe) roda no navegador.
- **Câmera ou galeria**, com guia oval e temporizador de 3 s.
- **Animação de escaneamento** com a malha de 478 pontos, medidas do maxilar, inclinação dos olhos,
  regiões de pele e máscara do cabelo.
- **Toque em cada nota** para ver as medidas por trás dela e dicas de como melhorar.
- **Compartilhar**: gera uma imagem 1080×1920 (formato stories) com o relatório.
- **Evolução**: as análises ficam salvas no aparelho, com gráfico de progresso.
- Funciona como **PWA** (dá para "Adicionar à tela inicial") e abre offline depois do primeiro uso.

## Como publicar

### Vercel (recomendado)

O app é estático (HTML/CSS/JS puro): não tem build nem dependências. O `vercel.json` já define
tudo (sem build, saída na raiz, cabeçalhos de câmera/segurança e cache do service worker).

**Pelo site (mais fácil):**
1. Entre em [vercel.com/new](https://vercel.com/new) com sua conta do GitHub.
2. Importe o repositório `Avaliador-de-potencial-goat`.
3. *Framework Preset*: **Other**. Não mexa em Build/Output (o `vercel.json` cuida disso).
4. Clique em **Deploy**. Em ~30 s o app fica em `https://<projeto>.vercel.app`.

Cada `git push` na `main` publica automaticamente em produção; outras branches geram
links de prévia.

**Pela linha de comando:**
```bash
npm i -g vercel
vercel          # primeira vez: faz login e cria o projeto (prévia)
vercel --prod   # publica em produção
```

### GitHub Pages (alternativa)

1. No GitHub: **Settings → Pages**.
2. Em *Build and deployment*, escolha **Deploy from a branch**, selecione `main` e a pasta **/ (root)** e salve.
3. Em ~1 minuto o app fica em `https://<seu-usuario>.github.io/<nome-do-repo>/`.

A câmera só funciona em **HTTPS** (Vercel e GitHub Pages já são HTTPS).

## Rodar localmente

```bash
python3 -m http.server 8080
# abra http://localhost:8080
```

`localhost` conta como contexto seguro, então a câmera funciona. Para testar no celular na mesma rede,
use um túnel HTTPS (ex.: `npx localtunnel --port 8080`) ou publique no GitHub Pages.

## Como as notas são calculadas

Tudo é determinístico (a mesma foto sempre dá o mesmo resultado). O rosto é "frontalizado" em 3D
antes das medidas, para que um rosto levemente virado não distorça as proporções.

| Nota | O que é medido |
| --- | --- |
| **Maxilar** | largura da mandíbula vs. maçãs do rosto, definição do ângulo da mandíbula, proporção queixo/lábio |
| **Maçãs do rosto** | quanto o rosto afina abaixo do zigomático, compacidade do terço médio |
| **Olhos** | inclinação cantal, distância entre pupilas, abertura, olheiras, simetria entre os olhos |
| **Masculinidade** | FWHR (largura ÷ altura do rosto), largura da mandíbula, altura da sobrancelha, terço inferior |
| **Feminilidade** | abertura dos olhos, altura da sobrancelha, mandíbula mais fina, volume dos lábios |
| **Pele** | textura (filtro passa-banda na luminância), manchas/espinhas (desvios locais de vermelhidão e escurecimento), uniformidade do tom e brilho — nas bochechas e testa |
| **Cabelo** | segmentação de cabelo: cobertura no topo, volume e posição da linha do cabelo |
| **Simetria** | espelhamento de 40 pares de pontos sobre a linha média do rosto |
| **Harmonia** | nariz ÷ distância entre olhos, boca ÷ pupilas, terços faciais |

**Atratividade** é a média ponderada das notas. **Potencial** recalcula essa média assumindo que
cada característica melhora o quanto é realisticamente possível com hábitos (pele e cabelo muito;
maxilar e maçãs com redução de gordura; olhos e proporções pouco).

Os pesos, faixas ideais e dicas ficam em [`assets/js/analyzer.js`](assets/js/analyzer.js) — é ali que
se ajusta a calibragem.

## Estrutura

```
index.html                 telas: início, câmera, escaneamento, relatório
assets/css/app.css         visual (tema escuro)
assets/js/app.js           navegação, câmera, animação, relatório, compartilhar
assets/js/vision.js        carrega o MediaPipe (rosto + cabelo) via CDN
assets/js/analyzer.js      medidas, notas, formato do rosto, plano
assets/js/landmarks.js     índices da malha facial
assets/js/share.js         imagem para stories
assets/js/history.js       histórico no aparelho
sw.js / manifest.webmanifest   PWA
vercel.json                configuração de deploy na Vercel
```

> Aviso exibido no app: o resultado é uma estimativa baseada em proporções e análise de imagem;
> luz, ângulo e câmera influenciam. É um guia de autocuidado e entretenimento.
