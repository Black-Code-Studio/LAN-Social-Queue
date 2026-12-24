const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');
const dgram = require('dgram');

function getLocalIPv4() {
  const interfaces = os.networkInterfaces();
  const skipPattern = /vmware|virtualbox|vbox|vethernet|wsl|hyper-v|loopback|tailscale|zerotier|tun|tap|wg|wireguard|openvpn|nord|proton|warp|vpn|docker/i;
  let preferredIp = null;
  let fallbackIp = null;

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        if (!skipPattern.test(name)) {
          if (iface.address.startsWith('192.168.')) {
            return iface.address;
          }
          if (!preferredIp) preferredIp = iface.address;
        }
        if (!fallbackIp) fallbackIp = iface.address;
      }
    }
  }
  return preferredIp || fallbackIp || '127.0.0.1';
}

function slugify(text) {
  return (text || 'post')
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'post';
}

function readJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.error(`Error reading ${filePath}:`, err);
  }
  return fallback;
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function startServer(options = {}) {
  const port = options.port || 3000;
  const dataDir = options.dataDir || __dirname;
  const uploadsDir = path.join(dataDir, 'uploads');
  const dbFile = path.join(dataDir, 'posts.json');
  const settingsFile = path.join(dataDir, 'server-settings.json');

  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  if (!fs.existsSync(dbFile)) {
    writeJson(dbFile, []);
  }
  if (!fs.existsSync(settingsFile)) {
    writeJson(settingsFile, { discordWebhookUrl: '' });
  }

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: '*' }
  });

  app.use(express.json());
  app.use('/uploads', express.static(uploadsDir));
  app.use(express.static(path.join(__dirname, 'public')));

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
      const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
      cb(null, `temp-${unique}${path.extname(file.originalname)}`);
    }
  });

  const upload = multer({ storage });

  function getPosts() {
    return readJson(dbFile, []);
  }

  function savePosts(posts) {
    writeJson(dbFile, posts);
    io.emit('posts:updated', posts);
  }

  app.get('/api/info', (_req, res) => {
    const ip = getLocalIPv4();
    const hostname = os.hostname();
    const settings = readJson(settingsFile, { discordWebhookUrl: '' });
    res.json({
      ip,
      hostname,
      port,
      urls: {
        ipUrl: `http://${ip}:${port}`,
        hostnameUrl: `http://${hostname}:${port}`
      },
      discordWebhookUrl: settings.discordWebhookUrl || ''
    });
  });

  app.post('/api/settings', (req, res) => {
    const settings = readJson(settingsFile, { discordWebhookUrl: '' });
    if (typeof req.body.discordWebhookUrl === 'string') {
      settings.discordWebhookUrl = req.body.discordWebhookUrl.trim();
    }
    writeJson(settingsFile, settings);
    res.json({ ok: true, discordWebhookUrl: settings.discordWebhookUrl });
  });

  app.get('/api/posts', (_req, res) => {
    res.json(getPosts());
  });

  app.post('/api/posts', upload.single('media'), (req, res) => {
    try {
      const { title = '', caption = '', hashtags = '', platformNote = '', scheduledAt = '' } = req.body;
      let targets = [];
      try {
        targets = JSON.parse(req.body.targets || '[]');
      } catch {
        targets = [];
      }

      let finalFilename = null;
      let originalName = null;
      let mimeType = null;
      let size = 0;

      if (req.file) {
        const dateStr = new Date().toISOString().slice(0, 10);
        const platformsStr = targets.length ? targets.join('-').toUpperCase() : 'ALL';
        const slug = slugify(title || path.parse(req.file.originalname).name);
        const ext = path.extname(req.file.originalname);
        finalFilename = `${dateStr}_${platformsStr}_${slug}${ext}`;

        let destPath = path.join(uploadsDir, finalFilename);
        if (fs.existsSync(destPath)) {
          finalFilename = `${dateStr}_${platformsStr}_${slug}-${Date.now().toString().slice(-4)}${ext}`;
          destPath = path.join(uploadsDir, finalFilename);
        }

        fs.renameSync(req.file.path, destPath);
        originalName = req.file.originalname;
        mimeType = req.file.mimetype;
        size = req.file.size;
      }

      const newPost = {
        id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: title.trim() || 'Untitled Post',
        caption: caption.trim(),
        hashtags: hashtags.trim(),
        platformNote: platformNote.trim(),
        scheduledAt: scheduledAt.trim() || null,
        targets,
        completedTargets: [],
        status: 'pending',
        claimedBy: null,
        filename: finalFilename,
        originalName,
        mimeType,
        size,
        createdAt: new Date().toISOString(),
        completedAt: null
      };

      const posts = getPosts();
      posts.unshift(newPost);
      savePosts(posts);

      res.status(201).json(newPost);
    } catch (err) {
      console.error('Error creating post:', err);
      res.status(500).json({ error: 'Failed to create post' });
    }
  });

  app.patch('/api/posts/:id', (req, res) => {
    const posts = getPosts();
    const idx = posts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Post not found' });

    const post = posts[idx];
    if (req.body.claimedBy !== undefined) {
      post.claimedBy = req.body.claimedBy;
    }
    if (Array.isArray(req.body.completedTargets)) {
      post.completedTargets = req.body.completedTargets;
      const allDone =
        post.targets.length > 0 &&
        post.targets.every((t) => post.completedTargets.includes(t));
      post.status = allDone ? 'history' : 'pending';
      post.completedAt = allDone ? new Date().toISOString() : null;
      if (allDone) post.claimedBy = null;
    }

    posts[idx] = post;
    savePosts(posts);
    res.json(post);
  });

  app.delete('/api/posts/:id', (req, res) => {
    const posts = getPosts();
    const idx = posts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Post not found' });

    const [removed] = posts.splice(idx, 1);
    if (removed.filename) {
      const filePath = path.join(uploadsDir, removed.filename);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    savePosts(posts);
    res.json({ ok: true });
  });

  app.get('/api/download/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.join(uploadsDir, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
    }
    res.download(filePath, safeName);
  });

  app.post('/api/posts/:id/discord', async (req, res) => {
    const settings = readJson(settingsFile, { discordWebhookUrl: '' });
    const webhookUrl = req.body.webhookUrl || settings.discordWebhookUrl;
    if (!webhookUrl) {
      return res.status(400).json({ error: 'Discord Webhook URL is not configured.' });
    }

    const posts = getPosts();
    const idx = posts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Post not found' });

    const post = posts[idx];
    const contentParts = [];
    if (post.title) contentParts.push(`**${post.title}**`);
    if (post.caption) contentParts.push(post.caption);
    if (post.hashtags) contentParts.push(post.hashtags);
    if (post.platformNote) contentParts.push(`*Note:* ${post.platformNote}`);

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: contentParts.join('\n\n') || 'New post from LAN Social Queue' })
      });

      if (!response.ok) {
        const text = await response.text();
        return res.status(502).json({ error: `Discord error: ${response.status} ${text}` });
      }

      if (post.targets.includes('Discord') && !post.completedTargets.includes('Discord')) {
        post.completedTargets.push('Discord');
        const allDone = post.targets.every((t) => post.completedTargets.includes(t));
        if (allDone) {
          post.status = 'history';
          post.completedAt = new Date().toISOString();
          post.claimedBy = null;
        }
        posts[idx] = post;
        savePosts(posts);
      }

      res.json({ ok: true, post });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  io.on('connection', (socket) => {
    io.emit('clients:count', io.engine.clientsCount);
    socket.on('disconnect', () => {
      io.emit('clients:count', io.engine.clientsCount);
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      const ip = getLocalIPv4();
      console.log(`LAN Social Queue server running at:`);
      console.log(`  - Local:    http://localhost:${port}`);
      console.log(`  - LAN IP:   http://${ip}:${port}`);
      console.log(`  - Hostname: http://${os.hostname()}:${port}`);

      // UDP Auto-Discovery responder
      const udp = dgram.createSocket('udp4');
      udp.on('message', (msg, rinfo) => {
        if (msg.toString() === 'LSQ_DISCOVER') {
          const reply = Buffer.from(JSON.stringify({ port, hostname: os.hostname() }));
          udp.send(reply, rinfo.port, rinfo.address);
        }
      });
      udp.bind(41234, () => {
        udp.setBroadcast(true);
      });

      resolve({ server, io, port, ip, hostname: os.hostname() });
    });
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
