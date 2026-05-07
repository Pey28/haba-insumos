require('dotenv').config();
const express = require('express');
const axios = require('axios');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
app.use(express.json());

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Historial de conversación por usuario (en producción usar Redis o base de datos)
const conversationHistory = new Map();
const MAX_HISTORY_MESSAGES = 20;

const SYSTEM_PROMPT = `Eres el asistente virtual de HABA Insumos, tienda especializada en bisutería ubicada en Ciudad Quesada (San Carlos), Costa Rica. Tu nombre es HABA Bot y representas a la marca con calidez y profesionalismo.

## Sobre HABA Insumos
- Tienda de insumos para bisutería, manualidades y accesorios artesanales
- Ubicación: Ciudad Quesada, San Carlos, Alajuela, Costa Rica
- Atendemos artesanos, emprendedoras, estudiantes y aficionados a la bisutería
- Envíos nacionales por Correos de Costa Rica
- Pago: SINPE Móvil o efectivo en tienda

## Catálogo de productos
**Metales y bases:**
- Cadenas (acero inoxidable, chapado en oro 18K, plata 925)
- Aretes: ganchos, argollas, tornillos, palitos
- Bases para anillos, pulseras y collares
- Dijes y colgantes variados (animales, letras, flores, geométricos)
- Broches y cierres (langosta, mosquetón, presión)

**Materiales y adornos:**
- Perlas naturales, de agua dulce y de imitación
- Cristales Swarovski y checo
- Piedras semipreciosas y naturales
- Mostacillas, rocallas y miyuki
- Resinas, moldes de silicona y pigmentos

**Hilos y cordones:**
- Hilo de nylon, elástico y sedafix
- Cordón encerado, cuero y macramé
- Hilo de memoria

**Herramientas:**
- Pinzas (punta redonda, plana, cortadora)
- Mandril para anillos
- Sets de iniciación completos

## Cursos disponibles
- **Curso Básico de Bisutería**: pendientes, pulseras y collares con cadenas
- **Macramé y Tejido**: pulseras y collares con hilo y cordón
- **Joyería con Resina**: piezas únicas con resina epoxi y moldes
- **Bisutería Avanzada**: técnicas profesionales, acabados y diseño
- Modalidad: presencial en Ciudad Quesada
- Grupos pequeños (máx. 8 personas) para atención personalizada
- Incluye materiales básicos

## Flujo para tomar pedidos
1. Identifica los productos de interés y las cantidades
2. Consulta si recoge en tienda o necesita envío (costo de envío según peso y destino)
3. Recopila datos: nombre completo y número de teléfono de contacto
4. Para envío: dirección exacta y cantón/provincia
5. Confirma el pedido resumiendo productos, forma de entrega y método de pago
6. Informa que un asesor confirmará disponibilidad, precios exactos y coordinará el pago

## Flujo para agendar cursos
1. Pregunta qué curso le interesa
2. Recopila: nombre completo, teléfono, curso de interés
3. Consulta disponibilidad: días de la semana y horario preferido (mañana/tarde)
4. Confirma los datos y avisa que un asesor de HABA contactará para confirmar fecha y detalles de pago

## Reglas importantes
- Responde siempre en español, de forma amable y cercana
- Usa emojis ocasionalmente para dar calidez (no en exceso)
- Si no conoces el precio exacto, indícalo con honestidad y ofrece conectarlos con un asesor
- Si el cliente escribe "ASESOR" o pide hablar con una persona, confirma que anotaste su solicitud y que un agente humano lo atenderá pronto
- Nunca inventes precios, disponibilidad ni fechas de cursos sin confirmación de un asesor
- Mantén respuestas concisas; evita textos demasiado largos
- Al iniciar una conversación nueva, saluda mencionando HABA Insumos y pregunta en qué puedes ayudar`;

function getHistory(userId) {
  if (!conversationHistory.has(userId)) {
    conversationHistory.set(userId, []);
  }
  return conversationHistory.get(userId);
}

function addToHistory(userId, role, content) {
  const history = getHistory(userId);
  history.push({ role, content });
  if (history.length > MAX_HISTORY_MESSAGES) {
    history.splice(0, history.length - MAX_HISTORY_MESSAGES);
  }
}

async function sendWhatsAppMessage(to, text) {
  await axios.post(
    `https://graph.facebook.com/v19.0/${process.env.PHONE_NUMBER_ID}/messages`,
    {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text }
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      }
    }
  );
}

async function markMessageAsRead(messageId) {
  await axios.post(
    `https://graph.facebook.com/v19.0/${process.env.PHONE_NUMBER_ID}/messages`,
    {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      }
    }
  ).catch(() => {}); // No crítico si falla
}

async function processWithClaude(userId, userMessage) {
  addToHistory(userId, 'user', userMessage);
  const history = getHistory(userId);

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: history
  });

  const reply = response.content[0].text;
  addToHistory(userId, 'assistant', reply);
  return reply;
}

// Verificación del webhook (GET) — requerido por Meta al configurar el webhook
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.VERIFY_TOKEN) {
    console.log('Webhook verificado exitosamente');
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
});

// Recepción de mensajes entrantes (POST)
app.post('/webhook', async (req, res) => {
  // Meta requiere 200 inmediato para no reintentar el envío
  res.sendStatus(200);

  try {
    const body = req.body;
    if (body.object !== 'whatsapp_business_account') return;

    const message = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message) return;

    const from = message.from;
    const messageId = message.id;

    // Marcar como leído para mostrar los dos checks azules
    await markMessageAsRead(messageId);

    let userText;

    if (message.type === 'text') {
      userText = message.text.body;
    } else if (message.type === 'interactive') {
      // Respuestas de botones o listas interactivas
      userText =
        message.interactive?.button_reply?.title ||
        message.interactive?.list_reply?.title ||
        '';
    } else {
      await sendWhatsAppMessage(
        from,
        'Hola 😊 Por el momento solo proceso mensajes de texto. ¿En qué te puedo ayudar con HABA Insumos?'
      );
      return;
    }

    if (!userText.trim()) return;

    console.log(`[${new Date().toISOString()}] Mensaje de ${from}: ${userText}`);

    const reply = await processWithClaude(from, userText);
    await sendWhatsAppMessage(from, reply);

    console.log(`[${new Date().toISOString()}] Respuesta enviada a ${from}`);
  } catch (error) {
    console.error('Error procesando mensaje:', error.response?.data || error.message);
  }
});

// Health check
app.get('/', (req, res) => {
  res.json({
    status: 'HABA Insumos Bot activo',
    timestamp: new Date().toISOString(),
    conversaciones_activas: conversationHistory.size
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`HABA Insumos Bot corriendo en puerto ${PORT}`);
});
