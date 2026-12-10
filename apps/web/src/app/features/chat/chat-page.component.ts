import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChatMessageDto } from '@residence-blue/shared';
import { AuthService } from '../../core/services/auth.service';
import { NetworkService } from '../../core/offline/network.service';
import { ChatService } from './chat.service';

@Component({
  selector: 'app-chat-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="flex flex-col w-full max-w-full h-[calc(100dvh-5.5rem)] max-md:h-[calc(100dvh-10.5rem)] min-h-[340px] rounded-2xl max-md:rounded-xl border border-outline-variant/60 bg-surface-container-lowest text-on-surface shadow-sm overflow-hidden"
      data-testid="chat-page-root"
    >
      <!-- En-tête Messagerie -->
      <header
        class="shrink-0 px-4 sm:px-5 py-3 border-b border-outline-variant/50 bg-surface-container-low flex items-center justify-between gap-3"
        data-testid="chat-header"
      >
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[24px]" aria-hidden="true">chat</span>
          </div>
          <div class="min-w-0">
            <h1 class="text-lg sm:text-xl font-bold text-on-surface leading-tight truncate">
              Messagerie interne
            </h1>
            <p class="text-xs sm:text-sm text-on-surface-variant truncate">
              Direction &bull; Réception
            </p>
          </div>
        </div>

        <div class="shrink-0 flex items-center gap-2">
          @if (!isOnline()) {
            <span
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold"
              data-testid="chat-offline-badge"
            >
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">wifi_off</span>
              <span>Hors ligne</span>
            </span>
          } @else if (chatService.sseConnected()) {
            <span
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-bold"
              data-testid="chat-live-badge"
            >
              <span class="w-2 h-2 rounded-full bg-emerald-600" aria-hidden="true"></span>
              <span>En direct</span>
            </span>
          }
        </div>
      </header>

      @if (!chatService.canAccessChat()) {
        <div
          class="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3"
          role="alert"
          data-testid="chat-forbidden"
        >
          <span class="material-symbols-outlined text-[48px] text-error" aria-hidden="true">lock</span>
          <p class="text-base font-bold text-on-surface">
            La messagerie interne est strictement réservée à la Direction et à la Réception.
          </p>
        </div>
      } @else {
        @if (displayError(); as err) {
          <div
            class="shrink-0 px-4 py-2.5 bg-error-container text-on-error-container border-b border-error/40 flex items-center justify-between gap-3 text-sm font-semibold"
            role="alert"
            data-testid="chat-error-banner"
          >
            <span class="min-w-0 break-words">{{ err }}</span>
            <button
              type="button"
              (click)="dismissError()"
              class="shrink-0 px-2.5 py-1 rounded-lg bg-error/15 text-on-error-container text-xs font-bold cursor-pointer"
            >
              Fermer
            </button>
          </div>
        }

        @if (selectedMessage(); as selected) {
          <div
            class="shrink-0 px-3 sm:px-5 py-2 border-b border-outline-variant/50 bg-surface-container flex flex-wrap items-center justify-between gap-2"
            data-testid="chat-selection-bar"
          >
            <div class="flex items-center gap-2 min-w-0">
              <span class="material-symbols-outlined text-[18px] text-primary shrink-0" aria-hidden="true">
                check_circle
              </span>
              <span class="text-xs sm:text-sm font-bold text-on-surface truncate">
                Message sélectionné
              </span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                (click)="clearSelection()"
                data-testid="chat-selection-cancel"
                class="min-h-[44px] px-3 rounded-xl border border-outline bg-surface-container-lowest text-on-surface text-xs sm:text-sm font-bold cursor-pointer"
              >
                Annuler
              </button>
              @if (canDeleteSelected()) {
                <button
                  type="button"
                  (click)="onDeleteSelected()"
                  [disabled]="chatService.sending()"
                  data-testid="chat-delete-selected-btn"
                  class="min-h-[44px] px-3.5 rounded-xl bg-error text-on-error text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span class="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span>
                  <span>Supprimer</span>
                </button>
              } @else {
                <span class="text-xs text-on-surface-variant">
                  Suppression réservée à l'auteur ou à la Direction
                </span>
              }
            </div>
          </div>
        }

        <!-- Zone des messages défilable -->
        <div
          #messagesContainer
          class="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 flex flex-col gap-3 bg-surface"
          data-testid="chat-messages-list"
          role="log"
          aria-live="polite"
        >
          @if (chatService.loading() && chatService.messages().length === 0) {
            <div class="flex-1 flex items-center justify-center text-sm font-medium text-on-surface-variant">
              Chargement des messages...
            </div>
          } @else if (chatService.messages().length === 0) {
            <div
              class="flex-1 flex flex-col items-center justify-center text-center gap-2 text-on-surface-variant px-4"
              data-testid="chat-empty-state"
            >
              <span class="material-symbols-outlined text-[44px] text-primary/70" aria-hidden="true">
                forum
              </span>
              <p class="text-base font-semibold text-on-surface">Aucun message pour le moment</p>
              <p class="text-sm">Écrivez un message ou envoyez un mémo vocal ci-dessous.</p>
            </div>
          } @else {
            @for (msg of chatService.messages(); track msg.id) {
              <div
                [class]="
                  isMine(msg)
                    ? 'flex flex-col items-end w-full'
                    : 'flex flex-col items-start w-full'
                "
                [attr.data-testid]="'chat-message-' + msg.id"
              >
                <div
                  class="flex items-center gap-2 mb-1 px-1 text-xs font-semibold text-on-surface-variant"
                >
                  <span>{{ isMine(msg) ? 'Vous' : msg.senderName }}</span>
                  <span aria-hidden="true">&bull;</span>
                  <span>{{ formatTime(msg.createdAt) }}</span>
                </div>

                <div
                  (click)="toggleSelectMessage(msg, $event)"
                  [attr.data-testid]="'chat-bubble-' + msg.id"
                  [class]="
                    (isMine(msg)
                      ? 'max-w-[85%] sm:max-w-[72%] rounded-2xl rounded-tr-sm px-4 py-2.5 bg-primary text-on-primary shadow-xs break-words cursor-pointer transition-shadow '
                      : 'max-w-[85%] sm:max-w-[72%] rounded-2xl rounded-tl-sm px-4 py-2.5 bg-surface-container-high text-on-surface border border-outline-variant/50 shadow-xs break-words cursor-pointer transition-shadow ') +
                    (selectedMessageId() === msg.id ? 'ring-2 ring-error ring-offset-2 ring-offset-surface' : '')
                  "
                >
                  @if (msg.type === 'AUDIO' && msg.audioUrl) {
                    <div class="flex flex-col gap-1.5 min-w-[210px] sm:min-w-[250px] max-w-full">
                      <div class="flex items-center gap-1.5 text-xs font-bold opacity-90">
                        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                          graphic_eq
                        </span>
                        <span>Message vocal</span>
                      </div>
                      @if (audioSrcFor(msg.audioUrl); as srcUrl) {
                        <audio
                          controls
                          preload="auto"
                          [src]="srcUrl"
                          data-testid="chat-audio-player"
                          class="w-full max-w-full h-10"
                        ></audio>
                      } @else {
                        <span class="text-xs opacity-80">Chargement du vocal...</span>
                      }
                    </div>
                  } @else {
                    <p
                      class="text-sm sm:text-base leading-relaxed whitespace-pre-wrap break-words"
                      data-testid="chat-message-text"
                    >
                      {{ msg.content }}
                    </p>
                  }

                  @if (msg.pendingOffline) {
                    <div class="mt-1 text-[11px] font-semibold opacity-85">
                      En attente de synchronisation
                    </div>
                  }
                </div>
              </div>
            }
          }
        </div>

        <!-- Zone de saisie toujours visible en bas -->
        <footer
          class="shrink-0 p-3 sm:p-4 border-t border-outline-variant/50 bg-surface-container-low"
          data-testid="chat-composer"
        >
          @if (isRecording()) {
            <div
              class="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border-2 border-error/60 bg-error-container/70 px-3.5 py-2.5 text-on-error-container"
              data-testid="chat-recording-indicator"
              role="status"
            >
              <div class="flex items-center gap-2 min-w-0">
                <span class="w-3 h-3 rounded-full bg-error animate-pulse shrink-0" aria-hidden="true"></span>
                <span class="text-sm sm:text-base font-bold truncate">
                  En train d'enregistrer... ({{ formatSeconds(recordingSeconds()) }})
                </span>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  (click)="cancelRecording()"
                  data-testid="chat-recording-cancel"
                  class="min-h-[44px] px-3.5 rounded-xl border border-outline bg-surface-container-lowest text-on-surface text-sm font-bold cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  (click)="stopAndSendRecording()"
                  [disabled]="chatService.sending()"
                  data-testid="chat-recording-send"
                  class="min-h-[44px] px-4 rounded-xl bg-primary text-on-primary text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  Envoyer
                </button>
              </div>
            </div>
          } @else {
            <form
              (ngSubmit)="onSendText()"
              class="flex items-center gap-2 w-full min-w-0"
            >
              <button
                type="button"
                (click)="startRecording()"
                [disabled]="chatService.sending() || !isOnline()"
                data-testid="chat-mic-btn"
                aria-label="Enregistrer un message vocal"
                title="Enregistrer un message vocal"
                class="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-lowest hover:bg-surface-container text-primary flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45"
              >
                <span class="material-symbols-outlined text-[24px]" aria-hidden="true">mic</span>
              </button>

              <input
                type="text"
                [(ngModel)]="draftText"
                name="chatDraftText"
                maxlength="2000"
                placeholder="Écrire un message..."
                aria-label="Écrire un message"
                data-testid="chat-text-input"
                class="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface placeholder-on-surface-variant/70 text-sm sm:text-base focus:outline-none focus:ring-2 focus:ring-primary"
              />

              <button
                type="submit"
                [disabled]="!draftText.trim() || chatService.sending()"
                data-testid="chat-send-btn"
                class="min-h-[44px] px-4 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-sm sm:text-base font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45"
              >
                <span class="material-symbols-outlined text-[20px]" aria-hidden="true">send</span>
                <span class="max-sm:hidden">Envoyer</span>
              </button>
            </form>
          }
        </footer>
      }
    </div>
  `,
})
export class ChatPageComponent implements OnInit, OnDestroy {
  readonly chatService = inject(ChatService);
  private readonly authService = inject(AuthService);
  private readonly network = inject(NetworkService, { optional: true });
  private readonly ngZone = inject(NgZone);

  @ViewChild('messagesContainer') private messagesContainer?: ElementRef<HTMLDivElement>;

  draftText = '';
  readonly isRecording = signal<boolean>(false);
  readonly recordingSeconds = signal<number>(0);
  readonly localError = signal<string | null>(null);
  readonly selectedMessageId = signal<string | null>(null);

  readonly isOnline = computed(() => (this.network ? this.network.isOnline() : true));
  readonly displayError = computed(() => this.localError() || this.chatService.errorMessage());
  readonly selectedMessage = computed(
    () => this.chatService.messages().find((m) => m.id === this.selectedMessageId()) ?? null,
  );
  readonly canDeleteSelected = computed(() => {
    const selected = this.selectedMessage();
    return selected ? this.chatService.canDeleteMessage(selected) : false;
  });

  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private recordedChunks: Blob[] = [];
  private recordTimer: ReturnType<typeof setInterval> | null = null;
  private cancelOnStop = false;

  constructor() {
    effect(() => {
      const len = this.chatService.messages().length;
      if (len > 0) {
        setTimeout(() => this.scrollToBottom(), 40);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    this.chatService.setChatOpen(true);
    if (this.chatService.canAccessChat()) {
      await this.chatService.loadMessages();
      this.chatService.connectStream();
    }
  }

  ngOnDestroy(): void {
    this.chatService.setChatOpen(false);
    this.cleanupRecorder();
  }

  isMine(msg: ChatMessageDto): boolean {
    return msg.senderId === this.authService.currentUser()?.id;
  }

  audioSrcFor(audioUrl: string | null): string | null {
    if (!audioUrl) return null;
    return this.chatService.audioBlobUrls()[audioUrl] || null;
  }

  dismissError(): void {
    this.localError.set(null);
    this.chatService.clearError();
  }

  toggleSelectMessage(msg: ChatMessageDto, event?: Event): void {
    const target = event?.target as HTMLElement | null;
    if (target?.closest('audio')) {
      return;
    }
    this.selectedMessageId.update((cur) => (cur === msg.id ? null : msg.id));
  }

  clearSelection(): void {
    this.selectedMessageId.set(null);
  }

  async onDeleteSelected(): Promise<void> {
    const selected = this.selectedMessage();
    if (!selected) return;
    this.localError.set(null);
    const ok = await this.chatService.deleteMessage(selected.id);
    if (ok) {
      this.selectedMessageId.set(null);
    }
  }

  async onSendText(): Promise<void> {
    const text = this.draftText.trim();
    if (!text) return;
    this.localError.set(null);
    const ok = await this.chatService.sendTextMessage(text);
    if (ok) {
      this.draftText = '';
      this.scrollToBottom();
    }
  }

  async startRecording(): Promise<void> {
    this.localError.set(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      this.localError.set("L'enregistrement vocal n'est pas pris en charge sur ce navigateur.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime =
        typeof MediaRecorder.isTypeSupported === 'function' &&
        MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : typeof MediaRecorder.isTypeSupported === 'function' &&
              MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      this.mediaStream = stream;
      this.mediaRecorder = recorder;
      this.recordedChunks = [];
      this.cancelOnStop = false;
      this.recordingSeconds.set(0);

      recorder.ondataavailable = (evt: BlobEvent) => {
        if (evt.data && evt.data.size > 0) {
          this.recordedChunks.push(evt.data);
        }
      };

      recorder.onstop = () => {
        const shouldCancel = this.cancelOnStop;
        const mime = recorder.mimeType || preferredMime || 'audio/webm';
        const chunks = [...this.recordedChunks];
        this.cleanupRecorder();

        this.ngZone.run(() => {
          this.isRecording.set(false);
          if (shouldCancel) return;
          const blob = new Blob(chunks, { type: mime });
          if (blob.size === 0) {
            this.localError.set('Enregistrement vocal vide.');
            return;
          }
          void this.chatService.uploadAudioMessage(blob, mime);
        });
      };

      recorder.start();
      this.isRecording.set(true);
      this.recordTimer = setInterval(() => {
        this.recordingSeconds.update((s) => s + 1);
      }, 1000);
    } catch {
      this.cleanupRecorder();
      this.isRecording.set(false);
      this.localError.set("Impossible d'accéder au microphone. Vérifiez les autorisations.");
    }
  }

  cancelRecording(): void {
    this.cancelOnStop = true;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
        return;
      } catch {
        // Fallback ci-dessous
      }
    }
    this.cleanupRecorder();
    this.isRecording.set(false);
  }

  stopAndSendRecording(): void {
    this.cancelOnStop = false;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
        return;
      } catch {
        this.localError.set("Erreur lors de l'arrêt de l'enregistrement.");
      }
    }
    this.cleanupRecorder();
    this.isRecording.set(false);
  }

  private cleanupRecorder(): void {
    if (this.recordTimer) {
      clearInterval(this.recordTimer);
      this.recordTimer = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignorer
        }
      }
      this.mediaStream = null;
    }
    this.mediaRecorder = null;
    this.recordedChunks = [];
  }

  private scrollToBottom(): void {
    const el = this.messagesContainer?.nativeElement;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }

  formatTime(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  formatSeconds(total: number): string {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
