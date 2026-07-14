document.addEventListener('DOMContentLoaded', function() {
    const SUPABASE_URL = 'https://tjrlgllusuzdqoetvtkd.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_h6e14VBgpxFG2fZQcdGLiQ_1aCWzh9V';
    const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    
    const colors = {
        sam: "#22c55e",
        kimi: "#619efa"
    };
    
    let currentUser = null;
    let showingStatus = false;
    let lastSeenStatusTime = null;
    let lastMessageDate = null;
    let pendingPasteFile = null;
    let currentChannel = null;
    let messageCache = new Map();
    let isLoading = false;

    // Reply / quote
    let replyingTo = null;

    // Typing indicator
    let typingChannel = null;
    let lastTypingSentAt = 0;
    let typingHideTimeout = null;

    // Voice messages
    let mediaRecorder = null;
    let audioChunks = [];
    let isRecording = false;
    let recordingTimerInterval = null;
    let recordingStartTime = null;
    let recordingCancelled = false;

    // Link previews (session cache only, not persisted)
    const linkPreviewCache = new Map();

    // Realtime presence (instant online/offline)
    let presenceChannel = null;
    let presentUsers = new Set();
    
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    
    const userDropdown = document.getElementById("userDropdown");
    const msgInput = document.getElementById("msg");
    const chatContainer = document.getElementById("chatContainer");
    const statusContainer = document.getElementById("statusContainer");
    const chatWrap = document.getElementById("chatWrap");
    const statusArea = document.getElementById("statusArea");
    const fullClearBtn = document.getElementById("fullClearBtn");
    const refreshTopBtn = document.getElementById("refreshTopBtn");
    const statusViewBtn = document.getElementById("statusViewBtn");
    const statusDot = document.getElementById("statusDot");
    const onlineUsersEl = document.getElementById("onlineUsers");
    const onlineList = document.getElementById("onlineList");
    const lastSeenContainer = document.getElementById("lastSeenContainer");
    const imageInput = document.getElementById("imageInput");
    const statusInput = document.getElementById("statusInput");
    const sendBtn = document.getElementById("sendBtn");
    const imageBtn = document.getElementById("imageBtn");
    const statusUploadBtn = document.getElementById("statusUploadBtn");
    const pastePreview = document.getElementById('pastePreview');
    const previewImage = document.getElementById('previewImage');
    const sendPastedBtn = document.getElementById('sendPastedBtn');
    const pasteViewOnce = document.getElementById('pasteViewOnce');

    const replyBar = document.getElementById('replyBar');
    const replyBarQuote = document.getElementById('replyBarQuote');
    const replyBarClose = document.getElementById('replyBarClose');
    const typingIndicator = document.getElementById('typingIndicator');

    const micBtn = document.getElementById('micBtn');
    const recordingBar = document.getElementById('recordingBar');
    const recTime = document.getElementById('recTime');
    const recCancelBtn = document.getElementById('recCancelBtn');

    const viewOnceModal = document.getElementById('viewOnceModal');
    const voImage = document.getElementById('voImage');
    const voCloseBtn = document.getElementById('voCloseBtn');

    const cameraInput = document.getElementById('cameraInput');
    const attachMenu = document.getElementById('attachMenu');
    const attachCameraItem = document.getElementById('attachCameraItem');
    const attachGalleryItem = document.getElementById('attachGalleryItem');

    const photoModal = document.getElementById('photoModal');
    const photoModalImg = document.getElementById('photoModalImg');
    const photoCloseBtn = document.getElementById('photoCloseBtn');

    // Save user selection
    function saveUserSelection(user) {
        if (user) {
            localStorage.setItem('selectedUser', user);
        } else {
            localStorage.removeItem('selectedUser');
        }
    }

    // Load user selection
    function loadUserSelection() {
        const savedUser = localStorage.getItem('selectedUser');
        if (savedUser && (savedUser === 'sam' || savedUser === 'kimi')) {
            userDropdown.value = savedUser;
            userDropdown.dispatchEvent(new Event('change'));
        }
    }

    // Auto-resize textarea
    msgInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 120) + 'px';
        sendTypingBroadcast();
    });

    function sendTypingBroadcast() {
        if (!currentUser || !typingChannel) return;
        const now = Date.now();
        if (now - lastTypingSentAt < 1500) return;
        lastTypingSentAt = now;
        typingChannel.send({
            type: 'broadcast',
            event: 'typing',
            payload: { username: currentUser }
        });
    }

    function sendTypingStopped() {
        if (!currentUser || !typingChannel) return;
        typingChannel.send({
            type: 'broadcast',
            event: 'stop-typing',
            payload: { username: currentUser }
        });
    }

    function setupTypingChannel() {
        if (typingChannel) return;
        typingChannel = supabase
            .channel('typing-channel')
            .on('broadcast', { event: 'typing' }, ({ payload }) => {
                if (!currentUser || showingStatus || payload.username === currentUser) return;
                typingIndicator.textContent = `${payload.username} is typing...`;
                typingIndicator.style.display = 'block';
                if (typingHideTimeout) clearTimeout(typingHideTimeout);
                typingHideTimeout = setTimeout(() => {
                    typingIndicator.style.display = 'none';
                }, 3000);
            })
            .on('broadcast', { event: 'stop-typing' }, ({ payload }) => {
                if (payload.username === currentUser) return;
                typingIndicator.style.display = 'none';
                if (typingHideTimeout) clearTimeout(typingHideTimeout);
            })
            .subscribe();
    }

    msgInput.addEventListener("keydown", function(e) {
        if (e.key === "Enter") {
            if (isMobile) {
                return;
            } else {
                if (e.shiftKey) {
                    return;
                } else {
                    e.preventDefault();
                    send();
                }
            }
        }
    });

    function formatMessageTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        
        const messageDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        
        if (messageDate.getTime() === today.getTime()) {
            return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } else if (messageDate.getTime() === yesterday.getTime()) {
            return `Yesterday ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        } else {
            return date.toLocaleDateString([], { 
                day: 'numeric', 
                month: 'short',
                year: now.getFullYear() !== date.getFullYear() ? 'numeric' : undefined
            }) + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
    }

    function formatLastSeen(timestamp) {
        if (!timestamp) return 'Offline';
        
        const lastSeen = new Date(timestamp);
        const now = new Date();
        const diffSeconds = Math.floor((now - lastSeen) / 1000);
        
        if (diffSeconds <= 30) return 'Online';
        
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        
        const lastSeenDate = new Date(lastSeen.getFullYear(), lastSeen.getMonth(), lastSeen.getDate());
        const timeString = lastSeen.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
        
        if (lastSeenDate.getTime() === today.getTime()) {
            return `Last seen today at ${timeString}`;
        } else if (lastSeenDate.getTime() === yesterday.getTime()) {
            return `Last seen yesterday at ${timeString}`;
        } else {
            const dateString = lastSeen.toLocaleDateString([], { 
                day: 'numeric', 
                month: 'short',
                year: lastSeen.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
            });
            return `Last seen ${dateString} at ${timeString}`;
        }
    }

    function addDateSeparatorIfNeeded(messageTime) {
        const messageDate = new Date(messageTime);
        const messageDateStr = messageDate.toDateString();
        
        if (lastMessageDate !== messageDateStr) {
            const separator = document.createElement('div');
            separator.className = 'date-separator';
            
            const today = new Date().toDateString();
            const yesterday = new Date(Date.now() - 86400000).toDateString();
            
            let dateText;
            if (messageDateStr === today) {
                dateText = 'Today';
            } else if (messageDateStr === yesterday) {
                dateText = 'Yesterday';
            } else {
                dateText = messageDate.toLocaleDateString([], { 
                    day: 'numeric', 
                    month: 'long',
                    year: messageDate.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined
                });
            }
            
            separator.innerHTML = `<span>${dateText}</span>`;
            chatContainer.appendChild(separator);
            lastMessageDate = messageDateStr;
        }
    }

    function isYouTubeLink(text) {
        const youtubeRegex = /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/.+$/;
        return youtubeRegex.test(text.trim());
    }

    function isLink(word) {
        return /^(https?:\/\/)[^\s]+$/i.test(word.trim());
    }

    function extractFirstUrl(text) {
        if (!text) return null;
        const m = text.match(/https?:\/\/[^\s]+/i);
        return m ? m[0] : null;
    }

    function formatMessageText(text) {
        if (!text) return '';
        const lines = text.split('\n');
        let formattedHtml = '';
        
        lines.forEach((line, index) => {
            const words = line.split(' ');
            words.forEach(word => {
                if (isLink(word)) {
                    formattedHtml += `<span class="message-link" onclick="window.open('${word}', '_blank')">${escapeHtml(word)}</span> `;
                } else {
                    formattedHtml += escapeHtml(word) + ' ';
                }
            });
            if (index < lines.length - 1) {
                formattedHtml += '<br>';
            }
        });
        
        return formattedHtml;
    }

    function isRestricted() {
        return currentUser === 'kimi';
    }

    function quoteSnippet(msg) {
        if (!msg) return { author: '', text: 'Message' };
        let text;
        if (msg.media_type === 'image') text = '📷 Photo';
        else if (msg.media_type === 'video') text = '🎥 Video';
        else if (msg.media_type === 'audio') text = '🎤 Voice message';
        else text = msg.text || '';
        return { author: msg.username, text };
    }

    function startReply(msg) {
        replyingTo = msg;
        const { author, text } = quoteSnippet(msg);
        replyBarQuote.innerHTML = `<span class="quote-author" style="color:${colors[author] || '#fff'};">${author}</span><span class="quote-text">${escapeHtml(text)}</span>`;
        replyBar.style.display = 'flex';
        msgInput.focus();
    }

    function cancelReply() {
        replyingTo = null;
        replyBar.style.display = 'none';
    }

    replyBarClose.addEventListener('click', cancelReply);

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.innerText = str == null ? '' : str;
        return div.innerHTML;
    }

    function renderQuoteBlock(msg) {
        if (!msg.reply_to) return '';
        const quoted = messageCache.get(msg.reply_to);
        const { author, text } = quoteSnippet(quoted);
        const authorLabel = quoted ? author : 'a message';
        return `<div class="quote-block" data-jump="${msg.reply_to}"><span class="quote-author" style="color:${colors[authorLabel] || '#fff'};">${authorLabel}</span><span class="quote-text">${escapeHtml(text || 'Message unavailable')}</span></div>`;
    }

    chatContainer.addEventListener('click', (e) => {
        const q = e.target.closest('.quote-block[data-jump]');
        if (!q) return;
        const target = chatContainer.querySelector(`[data-id="${q.dataset.jump}"]`);
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.style.transition = 'background 0.3s';
            const original = target.style.background;
            target.style.background = 'rgba(16,185,129,0.25)';
            setTimeout(() => { target.style.background = original; }, 900);
        }
    });

    document.addEventListener("paste", async function(e) {
        if (showingStatus) return;
        
        const items = e.clipboardData?.items;
        if (!items) return;
        
        for (let i = 0; i < items.length; i++) {
            if (items[i].type.indexOf('image') !== -1) {
                e.preventDefault();
                const file = items[i].getAsFile();
                if (file) await handlePastedImage(file);
                break;
            }
        }
    });

    async function handlePastedImage(file) {
        if (!currentUser) {
            alert('Please select a user first');
            return;
        }
        
        if (!file.type.startsWith('image/')) return;
        
        const reader = new FileReader();
        reader.onload = function(e) {
            previewImage.src = e.target.result;
            pastePreview.style.display = 'flex';
            pendingPasteFile = file;
        };
        reader.readAsDataURL(file);
        
        setTimeout(() => {
            if (pendingPasteFile === file) {
                pastePreview.style.display = 'none';
                pendingPasteFile = null;
            }
        }, 10000);
    }

    sendPastedBtn.addEventListener('click', async function() {
        if (!pendingPasteFile) {
            pastePreview.style.display = 'none';
            return;
        }
        
        pastePreview.style.display = 'none';
        const viewOnce = pasteViewOnce.checked;
        pasteViewOnce.checked = false;
        await uploadMedia(pendingPasteFile, { viewOnce });
        pendingPasteFile = null;
    });

    document.addEventListener('click', function(e) {
        if (pastePreview && !pastePreview.contains(e.target) && e.target !== msgInput) {
            pastePreview.style.display = 'none';
            pendingPasteFile = null;
        }
    });

    async function uploadImage(file, options = {}) {
        return uploadMedia(file, options);
    }

    async function uploadMedia(file, options = {}) {
        if (!currentUser) return;

        const isVideo = file.type.startsWith('video/');
        const isAudio = file.type.startsWith('audio/');
        const mediaType = isVideo ? 'video' : (isAudio ? 'audio' : 'image');
        
        const fileExt = file.name ? file.name.split('.').pop() : (isAudio ? 'webm' : 'png');
        const fileName = `chat_${Date.now()}.${fileExt}`;
        const filePath = `${currentUser}/${fileName}`;
        
        const { error: uploadError } = await supabase.storage
            .from('media')
            .upload(filePath, file);
            
        if (uploadError) {
            alert('Upload failed: ' + uploadError.message);
            return;
        }
        
        const { data: { publicUrl } } = supabase.storage
            .from('media')
            .getPublicUrl(filePath);
            
        const message = {
            username: currentUser,
            text: mediaType === 'audio' ? '' : (msgInput.value.trim() || ''),
            image_url: publicUrl,
            time: new Date().toISOString(),
            edited: false,
            media_type: mediaType,
            view_once: mediaType === 'image' ? !!options.viewOnce : false,
            reply_to: replyingTo ? replyingTo.id : null
        };
        
        const { error } = await supabase.from('messages').insert([message]);
        if (!error) {
            msgInput.value = '';
            msgInput.style.height = 'auto';
            cancelReply();
            await updateMyOnlineStatus();
        } else {
            alert('Failed to send message: ' + error.message);
        }
    }

    async function startRecording() {
        if (!currentUser) {
            alert('Please select a user first');
            return;
        }
        if (isRecording) return;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            alert('Voice messages are not supported on this browser');
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioChunks = [];
            recordingCancelled = false;
            mediaRecorder = new MediaRecorder(stream);

            mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) audioChunks.push(e.data);
            };

            mediaRecorder.onstop = async () => {
                stream.getTracks().forEach(track => track.stop());
                clearInterval(recordingTimerInterval);
                recordingBar.style.display = 'none';

                if (recordingCancelled || audioChunks.length === 0) return;

                const blob = new Blob(audioChunks, { type: 'audio/webm' });
                if (blob.size < 500) return; // too short / empty
                const file = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
                await uploadMedia(file);
            };

            mediaRecorder.start();
            isRecording = true;
            recordingStartTime = Date.now();
            recordingBar.style.display = 'flex';
            recTime.textContent = '0:00';
            recordingTimerInterval = setInterval(() => {
                const secs = Math.floor((Date.now() - recordingStartTime) / 1000);
                const m = Math.floor(secs / 60);
                const s = String(secs % 60).padStart(2, '0');
                recTime.textContent = `${m}:${s}`;
            }, 500);
        } catch (err) {
            alert('Microphone access denied or unavailable');
        }
    }

    function stopRecording(shouldSend) {
        if (!isRecording || !mediaRecorder) return;
        recordingCancelled = !shouldSend;
        isRecording = false;
        if (mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
    }

    function extractStoragePath(url) {
        if (!url) return null;
        const idx = url.indexOf('/media/');
        return idx >= 0 ? decodeURIComponent(url.slice(idx + '/media/'.length)) : null;
    }

    async function checkAnyStatus() {
        if (!currentUser) return;
        const oneDayAgo = new Date(Date.now() - 24*60*60*1000).toISOString();
        const { data } = await supabase
            .from('statuses')
            .select('username, time')
            .gt('time', oneDayAgo)
            .order('time', { ascending: false });
            
        if (data && data.length > 0) {
            statusViewBtn.style.display = 'inline-block';
            if (lastSeenStatusTime) {
                const newStatuses = data.filter(s => new Date(s.time) > new Date(lastSeenStatusTime));
                if (newStatuses.length > 0 && !showingStatus) {
                    statusDot.style.display = 'block';
                    statusViewBtn.classList.add('new-status-animation');
                } else {
                    statusDot.style.display = 'none';
                    statusViewBtn.classList.remove('new-status-animation');
                }
            }
        } else {
            statusViewBtn.style.display = 'none';
            statusDot.style.display = 'none';
            statusViewBtn.classList.remove('new-status-animation');
        }
    }

    async function updateMyOnlineStatus() {
        if (!currentUser) return;
        await supabase.from('online_users').upsert({
            username: currentUser,
            last_seen: new Date().toISOString()
        });
    }

    // Instant online/offline display driven by realtime Presence,
    // with online_users.last_seen kept only for the "Last seen at..." text.
    async function displayOnlineUsers() {
        if (!currentUser) {
            onlineUsersEl.style.display = "none";
            lastSeenContainer.style.display = "none";
            return;
        }
        
        const { data: allUsers } = await supabase
            .from('online_users')
            .select('username, last_seen')
            .in('username', ['sam', 'kimi']);
        
        let onlineListArray = [];
        let lastSeenHtml = '';
        
        for (const user of ['sam', 'kimi']) {
            if (user === currentUser) continue;
            
            if (presentUsers.has(user)) {
                onlineListArray.push(user);
                continue;
            }
            
            const userData = allUsers ? allUsers.find(u => u.username === user) : null;
            const lastSeen = userData ? userData.last_seen : null;
            lastSeenHtml += `<span style="color:${colors[user]};">${user}</span>: ${formatLastSeen(lastSeen)} `;
        }
        
        // Update UI
        onlineUsersEl.style.display = "block";
        onlineList.innerText = onlineListArray.length > 0 ? onlineListArray.join(', ') : 'none';
        
        if (lastSeenHtml) {
            lastSeenContainer.style.display = "block";
            lastSeenContainer.innerHTML = lastSeenHtml;
        } else {
            lastSeenContainer.style.display = "none";
        }
    }

    async function setupPresence() {
        if (presenceChannel) {
            await supabase.removeChannel(presenceChannel);
            presenceChannel = null;
            presentUsers = new Set();
        }
        if (!currentUser) return;

        presenceChannel = supabase.channel('presence-online', {
            config: { presence: { key: currentUser } }
        });

        presenceChannel
            .on('presence', { event: 'sync' }, () => {
                const state = presenceChannel.presenceState();
                presentUsers = new Set(Object.keys(state));
                displayOnlineUsers();
            })
            .subscribe(async (status) => {
                if (status === 'SUBSCRIBED') {
                    await presenceChannel.track({ online_at: new Date().toISOString() });
                }
            });
    }

    userDropdown.addEventListener("change", async (e) => {
        if (e.target.value) {
            if (currentUser) {
                if (currentChannel) {
                    await supabase.removeChannel(currentChannel);
                }
                if (presenceChannel) {
                    await presenceChannel.untrack();
                }
                await supabase.from('online_users').delete().eq('username', currentUser);
            }
            currentUser = e.target.value;
            saveUserSelection(currentUser);
            await updateMyOnlineStatus();
            chatContainer.innerHTML = '';
            lastMessageDate = null;
            messageCache.clear();
            await loadMessages();
            await setupPresence();
            await displayOnlineUsers();
            await checkAnyStatus();
            listenToMessages();
            setupTypingChannel();
        } else {
            const leavingUser = currentUser;
            currentUser = null;
            saveUserSelection(null);
            onlineUsersEl.style.display = "none";
            lastSeenContainer.style.display = "none";
            if (currentChannel) {
                supabase.removeChannel(currentChannel);
            }
            if (presenceChannel) {
                await supabase.removeChannel(presenceChannel);
                presenceChannel = null;
                presentUsers = new Set();
            }
            if (leavingUser) {
                await supabase.from('online_users').delete().eq('username', leavingUser);
            }
        }
    });

    async function send() {
        if (!currentUser) {
            alert('Please select a user first');
            return;
        }
        
        const text = msgInput.value.trim();
        if (!text) return;
        
        const message = {
            username: currentUser,
            text: text,
            time: new Date().toISOString(),
            edited: false,
            media_type: 'text',
            reply_to: replyingTo ? replyingTo.id : null
        };
        
        const tempId = Date.now();
        const tempDiv = document.createElement('div');
        tempDiv.className = 'msg own';
        tempDiv.id = `temp-${tempId}`;
        tempDiv.innerHTML = `<strong style="color:${colors[currentUser]};">${currentUser}</strong><br>${text.replace(/\n/g, '<br>')}<div class="time">Sending...</div>`;
        chatContainer.appendChild(tempDiv);
        chatContainer.scrollTop = chatContainer.scrollHeight;
        
        const { error } = await supabase.from('messages').insert([message]);
        
        if (!error) {
            msgInput.value = '';
            msgInput.style.height = 'auto';
            cancelReply();
            sendTypingStopped();
            await updateMyOnlineStatus();
            tempDiv.remove();
        } else {
            tempDiv.innerHTML = `<strong style="color:${colors[currentUser]};">${currentUser}</strong><br>${text.replace(/\n/g, '<br>')}<div class="time">Failed to send ❌</div>`;
            setTimeout(() => tempDiv.remove(), 3000);
        }
    }

    function addMessage(msg, isOwn) {
        if (messageCache.has(msg.id)) return;
        messageCache.set(msg.id, msg);
        
        const div = document.createElement('div');
        div.className = `msg ${isOwn ? 'own' : ''}`;
        div.dataset.id = msg.id;
        
        let pressTimer;
        let touchStartX = 0, touchStartY = 0, gestureLocked = false, horizontalSwipe = false;
        const SWIPE_MAX = 70, SWIPE_THRESHOLD = 46;

        div.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            gestureLocked = false;
            horizontalSwipe = false;
            pressTimer = setTimeout(() => showEditMenu(div, msg, isOwn), 500);
        }, { passive: true });

        div.addEventListener('touchmove', (e) => {
            if (!e.touches || e.touches.length !== 1) return;
            const touch = e.touches[0];
            const dx = touch.clientX - touchStartX;
            const dy = touch.clientY - touchStartY;

            if (!gestureLocked) {
                if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                    gestureLocked = true;
                    horizontalSwipe = Math.abs(dx) > Math.abs(dy);
                    clearTimeout(pressTimer);
                } else {
                    return;
                }
            }
            if (!horizontalSwipe || dx <= 0) return;

            e.preventDefault();
            const clamped = Math.min(dx, SWIPE_MAX);
            div.style.transition = 'none';
            div.style.transform = `translateX(${clamped}px)`;
            let icon = div.querySelector('.swipe-reply-icon');
            if (!icon) {
                icon = document.createElement('span');
                icon.className = 'swipe-reply-icon';
                icon.textContent = '↩️';
                div.appendChild(icon);
            }
            icon.style.opacity = Math.min(clamped / SWIPE_THRESHOLD, 1);
        }, { passive: false });

        div.addEventListener('touchend', () => {
            clearTimeout(pressTimer);
            const match = /translateX\(([\d.]+)px\)/.exec(div.style.transform || '');
            const dx = match ? parseFloat(match[1]) : 0;
            div.style.transition = 'transform 0.2s ease';
            div.style.transform = 'translateX(0)';
            const icon = div.querySelector('.swipe-reply-icon');
            if (icon) setTimeout(() => icon.remove(), 200);
            if (horizontalSwipe && dx >= SWIPE_THRESHOLD) {
                startReply(msg);
            }
            gestureLocked = false;
            horizontalSwipe = false;
        });

        div.addEventListener('mousedown', startPress);
        div.addEventListener('mouseup', cancelPress);
        div.addEventListener('mouseleave', cancelPress);
        
        function startPress(e) {
            pressTimer = setTimeout(() => showEditMenu(div, msg, isOwn), 500);
        }
        
        function cancelPress() {
            if (pressTimer) clearTimeout(pressTimer);
        }
        
        function isWithin20Minutes(messageTime) {
            return (new Date() - new Date(messageTime)) / (1000 * 60) <= 20;
        }
        
        function showEditMenu(element, message, isOwnMsg) {
            const existing = document.querySelector('.message-menu');
            if (existing) existing.remove();
            
            const menu = document.createElement('div');
            menu.className = 'message-menu';

            let itemsHtml = `<div class="menu-item reply-item"><span>↩️ Reply</span></div>`;
            const canEdit = isOwnMsg && isWithin20Minutes(message.time) && (!message.media_type || message.media_type === 'text');
            const canDelete = isOwnMsg && isWithin20Minutes(message.time);
            if (canEdit) itemsHtml += `<div class="menu-item edit-item"><span>✏️ Edit</span></div>`;
            if (canDelete) itemsHtml += `<div class="menu-item delete-item"><span>🗑️ Delete</span></div>`;
            menu.innerHTML = itemsHtml;
            
            const rect = element.getBoundingClientRect();
            menu.style.position = 'fixed';
            menu.style.left = `${rect.left + (rect.width / 2)}px`;
            menu.style.top = `${rect.top - 10}px`;
            menu.style.transform = 'translate(-50%, -100%)';

            menu.querySelector('.reply-item').onclick = () => {
                startReply(message);
                menu.remove();
            };
            
            const editItem = menu.querySelector('.edit-item');
            if (editItem) editItem.onclick = () => {
                editMessage(message);
                menu.remove();
            };
            
            const deleteItem = menu.querySelector('.delete-item');
            if (deleteItem) deleteItem.onclick = () => {
                deleteMessage(message.id);
                menu.remove();
            };
            
            document.body.appendChild(menu);
            
            setTimeout(() => {
                const closeMenu = (e) => {
                    if (!menu.contains(e.target) && e.target !== element) {
                        menu.remove();
                        document.removeEventListener('click', closeMenu);
                    }
                };
                document.addEventListener('click', closeMenu);
            }, 100);
        }
        
        async function editMessage(message) {
            const newText = prompt('Edit message:', message.text);
            if (newText && newText !== message.text) {
                const { error } = await supabase.from('messages').update({
                    text: newText,
                    edited: true,
                    edited_at: new Date().toISOString()
                }).eq('id', message.id);
                
                if (error) {
                    alert('Failed to edit message: ' + error.message);
                }
            }
        }
        
        async function deleteMessage(messageId) {
            if (confirm('Delete message?')) {
                const { error } = await supabase.from('messages').delete().eq('id', messageId);
                if (error) {
                    alert('Failed to delete message: ' + error.message);
                }
            }
        }
        
        let content = `<strong style="color:${colors[msg.username] || '#fff'};">${msg.username}</strong><br>`;
        content += renderQuoteBlock(msg);

        const mediaType = msg.media_type || (msg.image_url ? 'image' : 'text');
        const restricted = isRestricted();
        const noSaveAttrs = restricted ? `oncontextmenu="return false" draggable="false" style="-webkit-touch-callout:none;user-select:none;"` : '';
        const noDownloadCtrl = restricted ? `controlsList="nodownload noremoteplayback" disablePictureInPicture oncontextmenu="return false"` : '';

        if (mediaType === 'image' && msg.view_once) {
            if (!msg.image_url) {
                content += `<div class="view-once-placeholder opened">🔥 Photo · Opened</div>`;
            } else {
                content += `<div class="view-once-placeholder" data-voopen="1">🔥 Tap to view photo</div>`;
            }
            if (msg.text) content += `<div style="margin-top:5px;">${formatMessageText(msg.text)}</div>`;
        } else if (mediaType === 'image' && msg.image_url) {
            content += `<div><img src="${msg.image_url}" style="width:100%; max-width:320px; border-radius:15px; cursor:pointer;" ${noSaveAttrs} onclick="window.openPhotoModal(this.src)"></div>`;
            if (msg.text) content += `<div style="margin-top:5px;">${formatMessageText(msg.text)}</div>`;
        } else if (mediaType === 'video' && msg.image_url) {
            content += `<div class="video-msg"><video src="${msg.image_url}" controls ${noDownloadCtrl}></video></div>`;
            if (msg.text) content += `<div style="margin-top:5px;">${formatMessageText(msg.text)}</div>`;
        } else if (mediaType === 'audio' && msg.image_url) {
            content += `<div class="voice-msg"><audio src="${msg.image_url}" controls ${noDownloadCtrl}></audio></div>`;
        } else {
            content += formatMessageText(msg.text);
        }
        
        if (msg.edited) content += ` <span class="edited-tag">(edited)</span>`;
        content += `<div class="time">${formatMessageTime(msg.time)}${isOwn ? tickHtml(msg) : ''}</div>`;
        
        div.innerHTML = content;
        chatContainer.appendChild(div);
        chatContainer.scrollTop = chatContainer.scrollHeight;

        const voEl = div.querySelector('[data-voopen]');
        if (voEl) {
            voEl.addEventListener('click', (ev) => {
                ev.stopPropagation();
                openViewOnce(msg, isOwn, div);
            });
        }

        if (mediaType === 'text' && msg.text) {
            const url = extractFirstUrl(msg.text);
            if (url) attachLinkPreview(div, url);
        }

        if (!isOwn && !showingStatus && !msg.seen) {
            queueMarkSeen(msg.id);
        }
    }

    function tickHtml(msg) {
        const otherUser = currentUser === 'sam' ? 'kimi' : 'sam';
        let state = 'sent';
        if (msg.seen) state = 'seen';
        else if (presentUsers.has(otherUser)) state = 'delivered';

        if (state === 'sent') {
            return `<span class="ticks sent"><svg viewBox="0 0 16 11" xmlns="http://www.w3.org/2000/svg"><path d="M11.3 0.4 4.9 6.8 2.7 4.6 1.3 6l3.6 3.6L12.7 1.8z"/></svg></span>`;
        }
        return `<span class="ticks ${state}"><svg viewBox="0 0 20 11" xmlns="http://www.w3.org/2000/svg"><path d="M11.3 0.4 4.9 6.8 2.7 4.6 1.3 6l3.6 3.6L12.7 1.8z"/><path d="M15.3 0.4 8.9 6.8 6.7 4.6 5.3 6l3.6 3.6L16.7 1.8z"/></svg></span>`;
    }

    // Batch-mark incoming messages as seen (debounced so many messages = one update call)
    let pendingSeenIds = new Set();
    let seenFlushTimeout = null;
    function queueMarkSeen(id) {
        pendingSeenIds.add(id);
        if (seenFlushTimeout) clearTimeout(seenFlushTimeout);
        seenFlushTimeout = setTimeout(flushSeenQueue, 700);
    }
    async function flushSeenQueue() {
        if (pendingSeenIds.size === 0) return;
        const ids = Array.from(pendingSeenIds);
        pendingSeenIds.clear();
        await supabase.from('messages')
            .update({ seen: true, seen_at: new Date().toISOString() })
            .in('id', ids)
            .eq('seen', false);
    }

    async function openViewOnce(msg, isOwn, div) {
        if (!msg.image_url) return; // already opened/deleted
        voImage.src = msg.image_url;
        viewOnceModal.style.display = 'flex';

        if (!isOwn && !msg.viewed) {
            const path = extractStoragePath(msg.image_url);
            if (path) {
                await supabase.storage.from('media').remove([path]);
            }
            await supabase.from('messages').update({ viewed: true, image_url: null }).eq('id', msg.id);
            msg.viewed = true;
            msg.image_url = null;
            const placeholder = div.querySelector('.view-once-placeholder');
            if (placeholder) {
                placeholder.textContent = '🔥 Photo · Opened';
                placeholder.classList.add('opened');
                placeholder.removeAttribute('data-voopen');
            }
        }
    }

    voCloseBtn.addEventListener('click', () => {
        viewOnceModal.style.display = 'none';
        voImage.src = '';
    });
    viewOnceModal.addEventListener('click', (e) => {
        if (e.target === viewOnceModal) {
            viewOnceModal.style.display = 'none';
            voImage.src = '';
        }
    });

    function safeHostname(url) {
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
    }

    async function attachLinkPreview(container, url) {
        if (container.querySelector('.link-preview-card')) return;
        if (linkPreviewCache.has(url)) {
            renderLinkPreview(container, linkPreviewCache.get(url), url);
            return;
        }
        try {
            const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}&meta=false`);
            const json = await res.json();
            if (json.status === 'success' && json.data) {
                linkPreviewCache.set(url, json.data);
                renderLinkPreview(container, json.data, url);
            }
        } catch (e) {
            console.warn('Link preview failed', e);
        }
    }

    function renderLinkPreview(container, data, url) {
        if (!container.isConnected || container.querySelector('.link-preview-card')) return;
        const img = (data.image && data.image.url) || (data.logo && data.logo.url) || '';
        const card = document.createElement('a');
        card.href = url;
        card.target = '_blank';
        card.rel = 'noopener noreferrer';
        card.className = 'link-preview-card';
        card.innerHTML = `
            ${img ? `<img src="${img}" loading="lazy">` : ''}
            <div class="lp-body">
                <div class="lp-title">${escapeHtml(data.title || url)}</div>
                ${data.description ? `<div class="lp-desc">${escapeHtml(data.description)}</div>` : ''}
                <div class="lp-domain">${escapeHtml(safeHostname(data.url || url))}</div>
            </div>`;
        container.appendChild(card);
        chatContainer.scrollTop = chatContainer.scrollHeight;
    }

    function showLoadingIndicator() {
        const loadingDiv = document.createElement('div');
        loadingDiv.id = 'refreshLoadingIndicator';
        loadingDiv.className = 'loading-indicator';
        loadingDiv.innerHTML = '<span class="refresh-loading"></span> Refreshing messages...';
        chatContainer.appendChild(loadingDiv);
        chatContainer.scrollTop = chatContainer.scrollHeight;
    }

    function hideLoadingIndicator() {
        const loadingDiv = document.getElementById('refreshLoadingIndicator');
        if (loadingDiv) {
            loadingDiv.remove();
        }
    }

    async function loadMessages(showLoading = true) {
        if (!currentUser || isLoading) return;
        
        isLoading = true;
        
        if (showLoading) {
            showLoadingIndicator();
        }
        
        try {
            const { data, error } = await supabase
                .from('messages')
                .select('*')
                .order('time', { ascending: true });
                
            if (error) throw error;
            
            chatContainer.innerHTML = '';
            lastMessageDate = null;
            messageCache.clear();
            
            if (data && data.length > 0) {
                data.forEach(msg => {
                    addDateSeparatorIfNeeded(msg.time);
                    addMessage(msg, msg.username === currentUser);
                });
            } else {
                const emptyDiv = document.createElement('div');
                emptyDiv.className = 'loading-indicator';
                emptyDiv.innerText = 'No messages yet. Send a message!';
                chatContainer.appendChild(emptyDiv);
            }
        } catch (error) {
            console.error('Error loading messages:', error);
            const errorDiv = document.createElement('div');
            errorDiv.className = 'loading-indicator';
            errorDiv.innerText = 'Failed to load messages. Click RF to refresh.';
            chatContainer.appendChild(errorDiv);
        } finally {
            isLoading = false;
            if (showLoading) {
                hideLoadingIndicator();
            }
        }
    }

    async function refreshMessages() {
        if (!currentUser) {
            alert('Please select a user first');
            return;
        }
        
        // Add rotation animation
        refreshTopBtn.classList.add('spin-animation');
        
        await loadMessages();
        
        setTimeout(() => {
            refreshTopBtn.classList.remove('spin-animation');
        }, 500);
    }

    async function handleImageUpload(e) {
        if (!currentUser) {
            alert('Please select a user first');
            e.target.value = '';
            return;
        }
        
        const files = Array.from(e.target.files || []).filter(f =>
            f.type.startsWith('image/') || f.type.startsWith('video/')
        );

        if (files.length === 0) {
            e.target.value = '';
            return;
        }

        if (files.length === 1) {
            const file = files[0];
            if (file.type.startsWith('video/')) {
                await uploadMedia(file);
            } else {
                // Single image goes through the preview flow (view-once toggle available)
                await handlePastedImage(file);
            }
        } else {
            // Multiple files picked at once from gallery: send them one after another
            for (const file of files) {
                await uploadMedia(file);
            }
        }
        e.target.value = '';
    }

    async function handleStatusUpload(e) {
        if (!currentUser) {
            alert('Please select a user first');
            statusInput.value = '';
            return;
        }
        
        const file = e.target.files[0];
        if (!file) return;
        
        const fileExt = file.name.split('.').pop();
        const fileName = `status_${Date.now()}.${fileExt}`;
        const filePath = `${currentUser}/${fileName}`;
        
        const { error: uploadError } = await supabase.storage
            .from('media')
            .upload(filePath, file);
            
        if (uploadError) {
            alert('Upload failed: ' + uploadError.message);
            statusInput.value = '';
            return;
        }
        
        const { data: { publicUrl } } = supabase.storage
            .from('media')
            .getPublicUrl(filePath);
            
        const status = {
            username: currentUser,
            media_url: publicUrl,
            media_type: file.type.startsWith('image/') ? 'image' : 'video',
            caption: msgInput.value.trim() || '',
            time: new Date().toISOString()
        };
        
        const { error } = await supabase.from('statuses').insert([status]);
        
        if (!error) {
            msgInput.value = '';
            msgInput.style.height = 'auto';
            statusInput.value = '';
            alert('Status uploaded!');
            await updateMyOnlineStatus();
            setTimeout(checkAnyStatus, 1000);
        } else {
            alert('Failed to upload status: ' + error.message);
        }
    }

    function addStatus(status) {
        const div = document.createElement('div');
        div.className = 'status-item';
        div.style.borderColor = colors[status.username] || '#334155';
        
        let content = `<strong style="color:${colors[status.username] || '#fff'};">${status.username}</strong><br>`;
        
        if (status.caption) {
            content += `<div style="color:white; margin:8px 0;">${status.caption.replace(/\n/g, '<br>')}</div>`;
        }
        
        if (status.media_type === 'image') {
            content += `<img src="${status.media_url}" class="status-media" onclick="window.open(this.src)">`;
        } else {
            content += `<video src="${status.media_url}" class="status-media" controls></video>`;
        }
        
        content += `<div class="time">${formatMessageTime(status.time)}</div>`;
        div.innerHTML = content;
        statusContainer.prepend(div);
    }

    async function loadStatuses() {
        if (!currentUser) return;
        
        const oneDayAgo = new Date(Date.now() - 24*60*60*1000).toISOString();
        const { data, error } = await supabase
            .from('statuses')
            .select('*')
            .gt('time', oneDayAgo)
            .order('time', { ascending: false });
            
        if (error) {
            console.error('Error loading statuses:', error);
            return;
        }
        
        statusContainer.innerHTML = '';
        if (data && data.length > 0) {
            data.forEach(addStatus);
        } else {
            const emptyDiv = document.createElement('div');
            emptyDiv.className = 'loading-indicator';
            emptyDiv.innerText = 'No status updates';
            statusContainer.appendChild(emptyDiv);
        }
        
        lastSeenStatusTime = new Date().toISOString();
        statusDot.style.display = 'none';
        statusViewBtn.classList.remove('new-status-animation');
    }

    function toggleStatusView() {
        if (!currentUser) {
            alert('Please select a user first');
            return;
        }
        
        showingStatus = !showingStatus;
        
        if (showingStatus) {
            chatWrap.style.display = "none";
            statusArea.style.display = "flex";
            statusViewBtn.style.background = "#f97316";
            loadStatuses();
        } else {
            chatWrap.style.display = "flex";
            statusArea.style.display = "none";
            statusViewBtn.style.background = "#8b5cf6";
            loadMessages();
            checkAnyStatus();
        }
    }

    async function fullClear() {
        if (!currentUser) {
            alert('Please select a user first');
            return;
        }
        
        if (confirm('⚠️ WARNING: This will delete ALL messages and statuses for EVERYONE! Are you sure?')) {
            const { error: messagesError } = await supabase.from('messages').delete().neq('id', 0);
            const { error: statusesError } = await supabase.from('statuses').delete().neq('id', 0);
            
            if (!messagesError && !statusesError) {
                chatContainer.innerHTML = '';
                statusContainer.innerHTML = '';
                lastMessageDate = null;
                messageCache.clear();
                checkAnyStatus();
                alert('All data cleared!');
            } else {
                alert('Error clearing data');
            }
        }
    }

    function listenToMessages() {
        if (currentChannel) {
            supabase.removeChannel(currentChannel);
        }
        
        currentChannel = supabase
            .channel('messages-channel')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
                payload => {
                    if (currentUser && !showingStatus) {
                        addDateSeparatorIfNeeded(payload.new.time);
                        addMessage(payload.new, payload.new.username === currentUser);
                    }
                })
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' },
                () => { 
                    if (currentUser && !showingStatus) {
                        loadMessages(); 
                    }
                })
            .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' },
                () => { 
                    if (currentUser && !showingStatus) {
                        loadMessages(); 
                    }
                })
            .subscribe();
    }

    function listenToStatuses() {
        supabase
            .channel('statuses-channel')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'statuses' },
                payload => {
                    if (currentUser) {
                        statusViewBtn.style.display = 'inline-block';
                        if (showingStatus) {
                            addStatus(payload.new);
                        } else if (payload.new.username !== currentUser) {
                            statusDot.style.display = 'block';
                            statusViewBtn.classList.add('new-status-animation');
                        }
                    }
                })
            .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'statuses' },
                () => {
                    if (currentUser && showingStatus) loadStatuses();
                    setTimeout(checkAnyStatus, 1000);
                })
            .subscribe();
    }

    function listenToOnlineUsers() {
        supabase
            .channel('online-users-channel')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'online_users' },
                async () => {
                    if (currentUser) await displayOnlineUsers();
                })
            .subscribe();
    }

    function init() {
        listenToMessages();
        listenToStatuses();
        listenToOnlineUsers();
        setupTypingChannel();
        
        imageInput.addEventListener("change", handleImageUpload);
        statusInput.addEventListener("change", handleStatusUpload);
        refreshTopBtn.addEventListener("click", refreshMessages);

        // Voice message recording (press and hold)
        micBtn.addEventListener('mousedown', startRecording);
        micBtn.addEventListener('touchstart', (e) => { e.preventDefault(); startRecording(); }, { passive: false });
        micBtn.addEventListener('mouseup', () => stopRecording(true));
        micBtn.addEventListener('mouseleave', () => { if (isRecording) stopRecording(true); });
        micBtn.addEventListener('touchend', (e) => { e.preventDefault(); stopRecording(true); });
        recCancelBtn.addEventListener('click', () => stopRecording(false));
        
        // Update online status every 15 seconds (less frequent to reduce flickering)
        setInterval(async () => {
            if (currentUser) {
                await updateMyOnlineStatus();
                await displayOnlineUsers();
            }
        }, 15000); // 15 seconds
        
        setInterval(() => {
            if (currentUser) checkAnyStatus();
        }, 60000);
        
        window.addEventListener('beforeunload', () => {
            if (currentUser) {
                supabase.from('online_users').delete().eq('username', currentUser);
            }
        });

        // pagehide fires far more reliably than beforeunload on mobile (tab close, app switch/kill)
        window.addEventListener('pagehide', () => {
            if (currentUser) {
                if (presenceChannel) presenceChannel.untrack();
                supabase.from('online_users').delete().eq('username', currentUser);
            }
        });

        // Instant offline when user leaves the tab/app, instant online when they come back
        document.addEventListener('visibilitychange', async () => {
            if (!currentUser) return;
            if (document.hidden) {
                if (presenceChannel) await presenceChannel.untrack();
                await supabase.from('online_users').delete().eq('username', currentUser);
            } else {
                if (presenceChannel) await presenceChannel.track({ online_at: new Date().toISOString() });
                await updateMyOnlineStatus();
                await displayOnlineUsers();
            }
        });
        
        loadUserSelection();
    }

    sendBtn.addEventListener("click", send);
    imageBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = attachMenu.style.display === 'block';
        if (isOpen) {
            attachMenu.style.display = 'none';
            return;
        }
        const rect = imageBtn.getBoundingClientRect();
        attachMenu.style.left = `${rect.left}px`;
        attachMenu.style.top = `${rect.top - 8}px`;
        attachMenu.style.transform = 'translateY(-100%)';
        attachMenu.style.display = 'block';
    });

    attachCameraItem.addEventListener('click', () => {
        attachMenu.style.display = 'none';
        cameraInput.click();
    });

    attachGalleryItem.addEventListener('click', () => {
        attachMenu.style.display = 'none';
        imageInput.click();
    });

    document.addEventListener('click', (e) => {
        if (attachMenu.style.display === 'block' && !attachMenu.contains(e.target) && e.target !== imageBtn) {
            attachMenu.style.display = 'none';
        }
    });

    cameraInput.addEventListener('change', handleImageUpload);

    photoCloseBtn.addEventListener('click', () => {
        photoModal.style.display = 'none';
        photoModalImg.src = '';
    });
    photoModal.addEventListener('click', (e) => {
        if (e.target === photoModal) {
            photoModal.style.display = 'none';
            photoModalImg.src = '';
        }
    });
    window.openPhotoModal = function(src) {
        if (!src) return;
        photoModalImg.src = src;
        photoModal.style.display = 'flex';
    };

    statusUploadBtn.addEventListener("click", () => statusInput.click());
    statusViewBtn.addEventListener("click", toggleStatusView);
    fullClearBtn.addEventListener("click", fullClear);

    init();
});
