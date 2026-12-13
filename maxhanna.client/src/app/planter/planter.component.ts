import { AfterViewInit, Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { ChildComponent } from '../child.component';
import { UserPlant } from '../../services/datacontracts/planter/user-plant';
import { PlantSuggestion, PlantIdentificationResult } from '../../services/datacontracts/planter/plant-identification';
import { PlanterService } from '../../services/planter.service';
import { AppComponent } from '../app.component';
import { FileService } from '../../services/file.service';
import { FileEntry } from '../../services/datacontracts/file/file-entry';
import { UserEventService } from '../../services/user-event.service';

@Component({
  selector: 'app-planter',
  templateUrl: './planter.component.html',
  styleUrl: './planter.component.css',
  standalone: false
})
export class PlanterComponent extends ChildComponent implements OnInit, OnDestroy, AfterViewInit {
  @Input() inputtedParentRef?: AppComponent;
  @Input() showTitleBar = true;
  @Input() plantId?: number;
  @Output() hasData = new EventEmitter<boolean>();
  plants: UserPlant[] = [];
  viewingOtherPlants = false;
  selectedPlant: UserPlant | null = null;
  photos: FileEntry[] = [];
  loading = false;
  isMenuPanelOpen = false;
  identificationPhotoFile: FileEntry | null = null;
  identificationResult: PlantIdentificationResult | null = null;
  isIdentifying = false;
  identifyUploadProgress = 0;
  identifyStreamTokens = '';
  identifyErrorDetail = '';
  identifyAbortController: AbortController | null = null;
  selectedSuggestion: PlantSuggestion | null = null;
  customPlantName = '';
  newPlantName = '';
  newPlantSpecies = '';
  newPlantLocation = '';
  editName = '';
  editSpecies = '';
  editNotes = '';
  editLocation = '';
  analysisResult = '';
  analysisType = '';
  originalAnalysisType = '';
  isAnalyzing = false;
  chatInput = '';
  chatMessages: { role: string; text: string }[] = [];
  isChatting = false;
  selectedPhotoForAnalysis: FileEntry | null = null;
  uploadingProgress = 0;
  private waterNotificationShown = false;

  constructor(private planterService: PlanterService, private fileService: FileService, private userEventService: UserEventService) { super(); }

  async ngOnInit() {
    if (this.inputtedParentRef) { this.parentRef = this.inputtedParentRef; }

    if (this.plantId) {
      await this.loadPublicPlant(this.plantId);
      return;
    }
    await this.loadPlants();
  }

  private async loadPublicPlant(plantId: number): Promise<void> {
    this.isLoading = true;
    this.viewingOtherPlants = true;
    try {
      const plant = await this.planterService.getPublicPlant(plantId);
      if (!plant) {
        await this.loadPlants();
        return;
      }
      this.plants = [plant];
      await this.selectPlant(plant);
    } finally {
      this.isLoading = false;
    }
  }
  get isLoggedIn(): boolean { return !!this.parentRef?.user?.id; }
  async togglePlantView() {
    if (!this.isLoggedIn) return;
    const userId = this.parentRef?.user?.id;
    if (!userId) return;
    this.viewingOtherPlants = !this.viewingOtherPlants;
    this.selectedPlant = null;
    this.plants = this.viewingOtherPlants
      ? await this.planterService.getPublicPlants()
      : await this.planterService.getPlants(userId);
  }
  async onLoginClick() {
      if (!this.parentRef) return;
      this.parentRef.showOverlay(); 
  }
  hideLoginPopup() { 
      this.parentRef?.closeOverlay();
  }
  ngAfterViewInit() { }
  ngOnDestroy(): void {
    this.remove_me("PlanterComponent");
  }
  safeDestroy() { this.ngOnDestroy(); }

  async loadPlants() {
    this.isLoading = true;
    try {
      const userId = this.parentRef?.user?.id;
      this.plants = this.viewingOtherPlants || !userId
        ? await this.planterService.getPublicPlants()
        : await this.planterService.getPlants(userId);
      console.log("received plant data", this.plants);
      this.hasData.emit(this.plants.length > 0);
    } catch (e) {
      console.error('Failed to load plants', e);
      this.plants = [];
    } finally {
      this.isLoading = false;
    }
  }

  resetIdentification() {
    // Cancel any in-flight streaming
    if (this.identifyAbortController) {
      this.identifyAbortController.abort();
      this.identifyAbortController = null;
    }
    this.identificationPhotoFile = null;
    this.identificationResult = null;
    this.isIdentifying = false;
    this.identifyUploadProgress = 0;
    this.identifyStreamTokens = '';
    this.identifyErrorDetail = '';
    this.selectedSuggestion = null;
    this.customPlantName = '';
  }

  onIdentifyPhotoSelected(event: any) {
    const file = event.target.files?.[0];
    if (!file || !this.parentRef?.user?.id) return;
    this.resetIdentification();
    this.identifyUploadProgress = 0;
    this.planterService.uploadPhotoForIdentification(this.parentRef.user.id, file)
      .subscribe({
        next: async (event: any) => {
          if (event.type === 1 && event.total) {
            this.identifyUploadProgress = Math.round(100 * event.loaded / event.total);
          } else if (event.type === 4) {
            this.identifyUploadProgress = 0;
            const fileEntry = event.body as FileEntry;
            if (fileEntry?.id) {
              this.identificationPhotoFile = fileEntry;
              await this.runIdentification(fileEntry.id);
            }
          }
        },
        error: (err) => {
          console.error('Upload failed:', err);
          this.identifyUploadProgress = 0;
          this.parentRef?.showNotification('Photo upload failed.');
        }
      });
  }

  async runIdentification(fileId: number) {
    if (!this.parentRef?.user?.id) return;
    this.isIdentifying = true;
    this.identifyStreamTokens = '';
    this.identifyErrorDetail = '';
    this.identificationResult = null;

    // Cancel any previous in-flight request
    if (this.identifyAbortController) {
      this.identifyAbortController.abort();
    }
    this.identifyAbortController = new AbortController();
    const signal = this.identifyAbortController.signal;

    try {
      const result = await this.planterService.identifyPlantStream(
        this.parentRef.user.id,
        fileId,
        (token: string) => {
          // Append token to the live display
          this.identifyStreamTokens += token;
        },
        (status: string) => {
          // Status message (e.g. "Analyzing your plant photo...")
          // Could show in UI if needed
        },
        signal
      );

      if (!result) {
        this.identifyErrorDetail = 'The AI service did not respond. It may be temporarily unavailable. Please try again in a moment.';
        return;
      }

      // If the backend returned an error detail, show it
      if (result.errorDetail) {
        this.identifyErrorDetail = result.errorDetail;
        if (result.rawAiResponse) {
          this.identifyStreamTokens = result.rawAiResponse;
        }
      }

      if (result.suggestions?.length) {
        this.identificationResult = result;
        this.selectedSuggestion = result.topPick || result.suggestions[0];
        this.customPlantName = this.selectedSuggestion.species
          ? `${this.selectedSuggestion.name} (${this.selectedSuggestion.species})`
          : this.selectedSuggestion.name;
      } else if (!result.errorDetail) {
        this.identifyErrorDetail = 'The AI could not identify the plant from this photo. Try uploading a clearer image with the plant centered and well-lit.';
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      console.error('Identification failed:', e);
      this.identifyErrorDetail = `Identification failed: ${e?.message || 'Unknown error'}. The AI service may be experiencing issues.`;
    } finally {
      this.isIdentifying = false;
      this.identifyAbortController = null;
    }
  }

  selectSuggestion(suggestion: PlantSuggestion) {
    this.selectedSuggestion = suggestion;
    this.customPlantName = suggestion.species
      ? `${suggestion.name} (${suggestion.species})`
      : suggestion.name;
  }
  async addIdentifiedPlant() {
    if (!this.parentRef?.user?.id || !this.identificationPhotoFile?.id) return;
    const name = this.customPlantName.trim() || this.selectedSuggestion?.name?.trim() || 'Unknown Plant';
    const species = this.selectedSuggestion?.species?.trim() || undefined;
    const plantId = await this.planterService.addPlant(
      this.parentRef.user.id,
      name,
      species,
      undefined,
      undefined,
      this.identificationPhotoFile.id,
      this.identificationResult?.suggestedWaterHours
    );
    if (plantId) {
      this.resetIdentification();
      await this.loadPlants();
      const newPlant = this.plants.find(p => p.id === plantId);
      if (newPlant) {
        await this.selectPlant(newPlant);
      }
      this.userEventService.insertUserEvent(this.parentRef.user.id, 'plant_added', `Added ${name}`);
      this.parentRef?.showNotification(`Added ${name}!`);
    }
  }

  async addPlant() {
    if (!this.parentRef?.user?.id || !this.newPlantName.trim()) return;
    const plantId = await this.planterService.addPlant(
      this.parentRef.user.id,
      this.newPlantName.trim(),
      this.newPlantSpecies.trim() || undefined,
      undefined,
      this.newPlantLocation.trim() || undefined
    );
    this.userEventService.insertUserEvent(this.parentRef.user.id, 'plant_added', `Added ${this.newPlantName}`);

    if (plantId) {
      this.newPlantName = '';
      this.newPlantSpecies = '';
      this.newPlantLocation = '';
      await this.loadPlants();
    }
  }

  async selectPlant(plant: UserPlant) {
    this.selectedPlant = plant;
    this.editName = plant.name;
    this.editSpecies = plant.species || '';
    this.editNotes = plant.notes || '';
    this.editLocation = plant.location || '';
    this.analysisResult = '';
    this.analysisType = '';
    this.originalAnalysisType = '';
    this.chatMessages = [];
    this.chatInput = '';
    this.selectedPhotoForAnalysis = null;
    await this.loadPhotos();
  }

  backToList() {
    this.selectedPlant = null;
    this.photos = [];
    this.analysisResult = '';
    this.chatMessages = [];
  }

  async savePlantDetails() {
    if (!this.selectedPlant || this.viewingOtherPlants || !this.isLoggedIn) return;
    const success = await this.planterService.updatePlant(this.selectedPlant.id, {
      name: this.editName,
      species: this.editSpecies || undefined,
      notes: this.editNotes || undefined,
      location: this.editLocation || undefined,
    });
    if (success) {
      this.selectedPlant.name = this.editName;
      this.selectedPlant.species = this.editSpecies;
      this.selectedPlant.notes = this.editNotes;
      this.selectedPlant.location = this.editLocation;
      this.parentRef?.showNotification('Plant details saved.');
      await this.loadPlants();
    }
  }

  async deletePlant() {
    if (!this.selectedPlant || this.viewingOtherPlants || !this.parentRef?.user?.id) return;
    if (!confirm(`Delete ${this.selectedPlant.name}? This will remove all photos.`)) return;
    const success = await this.planterService.deletePlant(this.selectedPlant.id, this.parentRef.user.id);
    if (success) {
      this.parentRef?.showNotification('Plant deleted.');
      this.backToList();
      await this.loadPlants();
    }
  }

  needsWater(plant: UserPlant): boolean {
    if (!plant.suggestedWaterHours || !plant.lastWatered) return false;
    const elapsedMs = Date.now() - new Date(plant.lastWatered).getTime();
    const elapsedHours = elapsedMs / (1000 * 60 * 60);
    return elapsedHours >= plant.suggestedWaterHours;
  }

  getWaterStatusLabel(plant: UserPlant): string {
    if (!plant.suggestedWaterHours) return '';
    const due = this.needsWater(plant);
    if (!plant.lastWatered) return 'Water soon';
    if (due) return 'Needs water!';
    const next = new Date(new Date(plant.lastWatered).getTime() + plant.suggestedWaterHours * 60 * 60 * 1000);
    const hoursLeft = Math.round((next.getTime() - Date.now()) / (1000 * 60 * 60));
    if (hoursLeft < 1) return 'Due very soon';
    if (hoursLeft < 24) return `${hoursLeft}h until next water`;
    const days = Math.round(hoursLeft / 24);
    return `${days}d until next water`;
  }

  async waterPlant() {
    if (!this.selectedPlant || this.waterNotificationShown) return;
    this.waterNotificationShown = true;
    const now = new Date();
    const success = await this.planterService.updatePlant(this.selectedPlant.id, { lastWatered: now });
    if (success) {
      this.selectedPlant.lastWatered = now;
      const match = this.plants.find(p => p.id === this.selectedPlant!.id);
      if (match) match.lastWatered = now;
      this.parentRef?.showNotification(`${this.selectedPlant.name} has been watered!`);
    }
    // Reset the flag after a short delay to allow future notifications
    setTimeout(() => {
      this.waterNotificationShown = false;
    }, 1000);
  }

  async loadPhotos() {
    if (!this.selectedPlant) return;
    this.photos = await this.planterService.getPhotos(this.selectedPlant.id);
  }

  onFileSelected(event: any) {
    const file = event.target.files?.[0];
    if (!file || !this.selectedPlant || !this.parentRef?.user?.id) return;
    this.uploadPhoto(file);
  }

  uploadPhoto(file: File) {
    if (!this.selectedPlant || !this.parentRef?.user?.id) return;
    const maxPhotos = 10;
    if (this.photos.length >= maxPhotos) {
      this.parentRef?.showNotification(`Maximum ${maxPhotos} photos per plant. Delete one first.`);
      return;
    }

    this.uploadingProgress = 0;
    this.planterService.uploadPhoto(this.selectedPlant.id, this.parentRef.user.id, file)
      .subscribe({
        next: (event: any) => {
          if (event.type === 1 && event.total) {
            this.uploadingProgress = Math.round(100 * event.loaded / event.total);
          } else if (event.type === 4) {
            this.uploadingProgress = 0;
            this.loadPhotos();
          }
        },
        error: (err) => {
          console.error('Upload failed:', err);
          this.uploadingProgress = 0;
          this.parentRef?.showNotification('Photo upload failed.');
        }
      });
  }

  async deletePhoto(photo: FileEntry) {
    if (!this.parentRef?.user?.id) return;
    if (!confirm('Delete this photo?')) return;
    const success = await this.planterService.deletePhoto(photo.id, this.parentRef.user.id);
    if (success) {
      this.photos = this.photos.filter(p => p.id !== photo.id);
      this.parentRef?.showNotification('Photo deleted.');
    }
  }

  getPhotoSrc(photo: FileEntry): string {
    if (!this.parentRef) return '';
    this.parentRef.getSessionToken().then(token => {
      this.fileService.getFileSrcByFileId(photo.id, token).then(src => {
        const img = document.getElementById(`plant-photo-${photo.id}`) as HTMLImageElement;
        if (img) img.src = src;
      });
    });
    return '';
  }

  async analyzePlant(photo: FileEntry, type: string, regenerate?: boolean) {
    if (!this.parentRef?.user?.id || !this.selectedPlant) return;
    this.isAnalyzing = true;
    this.analysisResult = '';
    this.analysisType = type;
    this.originalAnalysisType = type;
    this.selectedPhotoForAnalysis = photo;

    const typeLabels: { [key: string]: string } = {
      'general': 'General Plant Analysis',
      'health': 'Health Analysis',
      'recommendations': 'Recommendations'
    };
    this.analysisType = typeLabels[type] || type;

    const result = await this.planterService.analyzePlant(
      this.parentRef.user.id,
      this.selectedPlant.id,
      photo.id,
      type,
      regenerate
    );
    if (result) {
      this.analysisResult = this.parseMessage(result);
    } else {
      this.analysisResult = 'Analysis failed. Please try again.';
    }
    this.isAnalyzing = false;
  }

  async sendChat() {
    if (!this.chatInput.trim() || !this.parentRef?.user?.id || !this.selectedPlant) return;
    const message = this.chatInput.trim();
    this.chatInput = '';
    this.chatMessages.push({ role: 'user', text: message });
    this.isChatting = true;

    const photoFileId = this.selectedPhotoForAnalysis?.id;
    const result = await this.planterService.chatAboutPlant(
      this.parentRef.user.id,
      this.selectedPlant.id,
      message,
      photoFileId
    );
    if (result) {
      this.chatMessages.push({ role: 'ai', text: this.parseMessage(result) });
    } else {
      this.chatMessages.push({ role: 'ai', text: 'Sorry, I could not respond right now.' });
    }
    this.isChatting = false;
  }

  parseMessage(message: string): string {
    if (!message) return '';
    return message
      .replace(/```(\w+)?\n?([\s\S]*?)```/g, '<pre><code>$2</code></pre>')
      .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
      .replace(/__(.*?)__/g, '<b>$1</b>')
      .replace(/\*(.*?)\*/g, '<i>$1</i>')
      .replace(/_(.*?)_/g, '<i>$1</i>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/^## (.*$)/gim, '<h3>$1</h3>')
      .replace(/^### (.*$)/gim, '<h4>$1</h4>')
      .replace(/^\s*[-*] (.*$)/gim, '<li>$1</li>')
      .replace(/(<li>.*<\/li>)/gims, '<ul>$1</ul>')
      .replace(/\n/g, '<br>');
  }

  showMenuPanel() { this.isMenuPanelOpen = true; this.parentRef?.showOverlay(); }
  closeMenuPanel() { this.isMenuPanelOpen = false; this.parentRef?.closeOverlay(); }
}