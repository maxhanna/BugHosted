import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnChanges, OnInit, AfterViewInit, Output, SimpleChanges, ViewChild } from '@angular/core'; 
import { CrawlerService } from '../../services/crawler.service';
import { ChildComponent } from '../child.component';
import { AppComponent } from '../app.component'; 
import { YoutubeVideo } from '../../services/datacontracts/youtube';
  
@Component({
  selector: 'app-youtube-search',
  templateUrl: './youtube-search.component.html',
  styleUrl: './youtube-search.component.css',
  standalone: false,  
  changeDetection: ChangeDetectionStrategy.OnPush 
})
export class YoutubeSearchComponent extends ChildComponent implements OnChanges, OnInit, AfterViewInit { 
  videos: YoutubeVideo[] = []; 
  hasSearched = false;
  isSearchingYoutube = false;
  addedVideos = new Set<string>();

  @Input() keyword: string = '';
  @Input() inputtedParentRef?: AppComponent;
  @Output() selectVideoEvent = new EventEmitter<YoutubeVideo>();
  
  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  constructor(private crawlerService: CrawlerService, private cdr: ChangeDetectorRef) { super(); }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['keyword'] && this.keyword?.trim()) {
      // The first input update can arrive before the template's search input has
      // been created (especially when this component is opened by *ngIf). Wait for
      // ngAfterViewInit, which copies the value and focuses the field.
      if (!this.searchInput) return;
      const parent = this.inputtedParentRef ?? this.parentRef;
      if (this.keyword === parent?.getYoutubeSearchKeyword()) {
        this.videos = parent?.getYoutubeSearchResults() ?? [];
        this.keyword = parent?.getYoutubeSearchKeyword() ?? '';
        setTimeout(() => { 
          if (this.searchInput && this.searchInput.nativeElement) {
            this.searchInput.nativeElement.value = this.keyword;
          }
        }, 100);
      } else { 
        this.search();
      }
    } 
  }

  ngOnInit() { 
    const parent = this.inputtedParentRef ?? this.parentRef;
    parent?.notifyYoutubeSearchOpened(); 
  }

  ngAfterViewInit() { 
    try {
      const parent = this.inputtedParentRef ?? this.parentRef;
      const parentKeyword = parent?.getYoutubeSearchKeyword() ?? '';
      if ((!this.keyword || !this.keyword.trim()) && parentKeyword) {
        if (this.searchInput && this.searchInput.nativeElement) {
          this.searchInput.nativeElement.value = parentKeyword;
        }
      }
      this.videos = parent?.getYoutubeSearchResults() ?? [];
      this.focusSearchInput();
    } catch (e) { console.error(e); }
  }

  focusSearchInput() {
    const input = this.searchInput?.nativeElement;
    if (!input) return;
    input.focus();
    input.select();
  }

  selectVideo(video: YoutubeVideo) {
    this.selectVideoEvent.emit(video);
    const key = video.url || (video as any).id || video.title;
    this.addedVideos.add(key);
    this.cdr.markForCheck();
    setTimeout(() => {
      this.addedVideos.delete(key);
      this.cdr.markForCheck();
    }, 2000);
  }

  async search() {
    this.startLoading();
    this.isSearchingYoutube =  true;
    this.videos = [];    
    this.cdr.markForCheck();

    const keyword = this.searchInput?.nativeElement?.value?.trim();
    if (keyword) {
      const result = await this.crawlerService.searchYoutube(keyword);
      if (Array.isArray(result)) {
        this.videos = result as YoutubeVideo[];
        const parent = this.inputtedParentRef ?? this.parentRef;
        if (parent) {
          parent.setYoutubeSearchResults(keyword, result); 
        }
      }
    } 
    this.hasSearched = true;
    this.stopLoading();
    this.isSearchingYoutube = false;
    this.cdr.markForCheck();
  }
}
