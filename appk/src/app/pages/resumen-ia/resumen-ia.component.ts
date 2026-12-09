import { Component, EventEmitter, HostListener, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { CfdiApiService } from '../../services/cfdi-api.service';
import { AlcanceResumenIa, generarTextoResumenIa } from './resumen-ia.texto';

/**
 * Diálogo "Preparar para IA": arma un resumen del periodo para pegarlo en el asistente
 * de IA del usuario. Kaptah no envía nada; el usuario revisa el texto y decide dónde pegarlo.
 */
@Component({
  selector: 'app-resumen-ia',
  standalone: true,
  imports: [CommonModule, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <div class="ria-overlay" (click)="cerrar.emit()"></div>
    <section class="ria-panel" role="dialog" aria-modal="true" aria-labelledby="ria-titulo">
      <header class="ria-header">
        <h2 id="ria-titulo"><mat-icon>auto_awesome</mat-icon> Preparar para IA</h2>
        <button mat-icon-button type="button" aria-label="Cerrar" (click)="cerrar.emit()">
          <mat-icon>close</mat-icon>
        </button>
      </header>

      <p class="ria-ayuda">
        Resumen {{ textoAlcance }} del {{ fechaCorta(fechaInicio) }} al {{ fechaCorta(fechaFin) }} para pegarlo en su asistente de IA.
        Kaptah no envía nada: usted revisa el texto y decide dónde pegarlo. Las cifras las calcula el sistema; la IA solo las interpreta.
      </p>

      <div class="ria-opciones">
        <label><input type="checkbox" [(ngModel)]="ocultarDatos" (ngModelChange)="regenerar()"> Ocultar RFC, nombres y folios fiscales (recomendado)</label>
        <label><input type="checkbox" [(ngModel)]="incluirPrincipales" (ngModelChange)="regenerar()"> Incluir principales clientes y proveedores</label>
      </div>

      <div class="ria-cuerpo">
        <div class="ria-cargando" *ngIf="cargando">
          <mat-spinner diameter="36"></mat-spinner>
          <span>Calculando el resumen del periodo…</span>
        </div>
        <div class="ria-error" *ngIf="!cargando && error">
          <mat-icon>error_outline</mat-icon> {{ error }}
          <button mat-stroked-button type="button" (click)="cargar()">Reintentar</button>
        </div>
        <textarea
          *ngIf="!cargando && !error"
          class="ria-texto"
          [(ngModel)]="texto"
          spellcheck="false"
          aria-label="Texto para la IA"></textarea>
      </div>

      <div class="ria-equivalencias" *ngIf="!cargando && !error && ocultarDatos && equivalencias.length">
        <button type="button" class="ria-link" (click)="verEquivalencias = !verEquivalencias">
          <mat-icon>{{ verEquivalencias ? 'expand_less' : 'expand_more' }}</mat-icon>
          Equivalencias de alias ({{ equivalencias.length }}) · solo en su pantalla, no se copian
        </button>
        <ul *ngIf="verEquivalencias">
          <li *ngFor="let e of equivalencias"><strong>{{ e.alias }}</strong> = {{ e.real }}</li>
        </ul>
      </div>

      <footer class="ria-footer">
        <div class="ria-copiar">
          <button mat-raised-button color="primary" type="button" [disabled]="cargando || !!error || !texto" (click)="copiar()">
            <mat-icon>{{ copiado ? 'check' : 'content_copy' }}</mat-icon>
            {{ copiado ? 'Copiado' : 'Copiar al portapapeles' }}
          </button>
          <span class="ria-contador">{{ texto.length | number }} caracteres</span>
        </div>
        <div class="ria-destinos">
          <span>Después péguelo con Ctrl+V en:</span>
          <button mat-stroked-button type="button" *ngFor="let d of destinos" (click)="abrir(d.url)">{{ d.nombre }}</button>
        </div>
      </footer>
    </section>
  `,
  styles: [`
    :host { position: fixed; inset: 0; z-index: 1100; display: flex; align-items: center; justify-content: center; }
    .ria-overlay { position: absolute; inset: 0; background: rgba(15, 23, 42, 0.45); }
    .ria-panel {
      position: relative; width: min(880px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
      display: flex; flex-direction: column; gap: 12px; padding: 20px 22px;
      background: #fff; border-radius: 14px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
    }
    .ria-header { display: flex; align-items: center; justify-content: space-between; }
    .ria-header h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 20px; color: #6a1b9a; }
    .ria-ayuda { margin: 0; color: #475569; font-size: 13px; line-height: 1.45; }
    .ria-opciones { display: flex; flex-wrap: wrap; gap: 6px 22px; font-size: 14px; color: #1e293b; }
    .ria-opciones label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
    .ria-opciones input { accent-color: #8e24aa; width: 16px; height: 16px; }
    .ria-cuerpo { flex: 1 1 auto; min-height: 260px; display: flex; }
    .ria-texto {
      flex: 1; width: 100%; min-height: 320px; resize: vertical; padding: 12px;
      font-family: Consolas, 'Courier New', monospace; font-size: 12.5px; line-height: 1.45;
      border: 1px solid #cbd5e1; border-radius: 8px; color: #0f172a; background: #f8fafc;
    }
    .ria-cargando, .ria-error {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: #64748b;
    }
    .ria-error { color: #b91c1c; }
    .ria-equivalencias { font-size: 13px; color: #334155; }
    .ria-equivalencias ul { margin: 6px 0 0; padding-left: 20px; max-height: 140px; overflow: auto; }
    .ria-link {
      display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none;
      color: #6a1b9a; cursor: pointer; font: inherit;
    }
    .ria-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .ria-copiar { display: flex; align-items: center; gap: 12px; }
    .ria-contador { font-size: 12px; color: #64748b; }
    .ria-destinos { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; color: #475569; }
    @media (max-width: 600px) {
      .ria-panel { padding: 16px; }
      .ria-texto { min-height: 240px; }
    }
  `]
})
export class ResumenIaComponent implements OnInit {
  @Input() alcance: AlcanceResumenIa = 'todo';
  @Input() fechaInicio = '';
  @Input() fechaFin = '';
  @Output() cerrar = new EventEmitter<void>();

  cargando = true;
  error = '';
  ocultarDatos = true;
  incluirPrincipales = true;
  texto = '';
  copiado = false;
  verEquivalencias = false;
  equivalencias: { alias: string; real: string }[] = [];

  readonly destinos = [
    { nombre: 'ChatGPT', url: 'https://chatgpt.com/' },
    { nombre: 'Claude', url: 'https://claude.ai/new' },
    { nombre: 'Gemini', url: 'https://gemini.google.com/app' }
  ];

  private resumen: any = null;
  private copiadoTimer?: ReturnType<typeof setTimeout>;

  constructor(private cfdiApiService: CfdiApiService) {}

  get textoAlcance(): string {
    return this.alcance === 'ingresos' ? 'de ingresos' : this.alcance === 'egresos' ? 'de egresos' : 'de ingresos y egresos';
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cerrar.emit();
  }

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    this.error = '';
    this.cfdiApiService.getResumenIa(this.fechaInicio, this.fechaFin).subscribe({
      next: (res: any) => {
        this.resumen = res?.resumen || null;
        if (!this.resumen) {
          this.error = 'No se pudo generar el resumen del periodo.';
        } else {
          this.regenerar();
        }
        this.cargando = false;
      },
      error: (err: any) => {
        console.error('Error generando resumen para IA:', err);
        this.error = err?.message || 'No se pudo generar el resumen del periodo.';
        this.cargando = false;
      }
    });
  }

  // Al cambiar una opción se vuelve a generar el texto (se pierden ediciones manuales)
  regenerar(): void {
    if (!this.resumen) {
      return;
    }
    const r = generarTextoResumenIa(this.resumen, {
      alcance: this.alcance,
      ocultarDatos: this.ocultarDatos,
      incluirPrincipales: this.incluirPrincipales
    });
    this.texto = r.texto;
    this.equivalencias = [...r.equivalencias].sort((a, b) =>
      a.alias.localeCompare(b.alias, 'es', { numeric: true })
    );
  }

  async copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.texto);
    } catch {
      // Respaldo para navegadores sin acceso al portapapeles
      const area = document.createElement('textarea');
      area.value = this.texto;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    this.copiado = true;
    clearTimeout(this.copiadoTimer);
    this.copiadoTimer = setTimeout(() => (this.copiado = false), 2500);
  }

  abrir(url: string): void {
    window.open(url, '_blank', 'noopener');
  }

  fechaCorta(iso: string): string {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  }
}