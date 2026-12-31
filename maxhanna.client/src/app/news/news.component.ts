import { Component, ElementRef, Input, OnInit, ViewChild } from '@angular/core';
import { ChildComponent } from '../child.component';
import { NewsService } from '../../services/news.service';
import { Article, ArticlesResult, Statuses } from '../../services/datacontracts/news/news-data';
import { NotepadService } from '../../services/notepad.service';
@Component({
    selector: 'app-news',
    templateUrl: './news.component.html',
    styleUrl: './news.component.css',
    standalone: false
})
export class NewsComponent extends ChildComponent implements OnInit {
  newsArticles?: undefined | ArticlesResult;
  selectedArticle?: Article;
  @Input() articleId?: number;
  notifications: string[] = [];
  defaultSearch? : string;
  searchText: string = '';
  private activeKeywords: string = '';
  currentPage: number = 1;
  pageSize: number = 10; 
  totalPages: number = 1;
  totalResults: number = 0;
  isMenuPanelOpen: boolean = false;
  showMenuPanel() {
    this.isMenuPanelOpen = true;
    this.parentRef?.showOverlay();
  }
  closeMenuPanel() {
    this.isMenuPanelOpen = false;
    this.parentRef?.closeOverlay();
  }
  @ViewChild('searchKeywords') searchKeywords?: ElementRef<HTMLInputElement>;
  @ViewChild('defaultSearchInput') defaultSearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('newsList') newsList!: ElementRef<HTMLDivElement>; 
  constructor(private newsService: NewsService, private notepadService: NotepadService) {
    super();
  }
  async ngOnInit() {
    if (this.articleId && this.articleId > 0) {
      await this.openArticleById(this.articleId);
      return;
    }
    this.isLoading = true;
    let preventLoadNews = false;
    if (this.defaultSearch && this.defaultSearch.trim()) {
      this.searchText = this.defaultSearch.trim();
      preventLoadNews = true;
      setTimeout(() => this.searchByKeyword(), 30);
    } else if (this.parentRef?.user?.id) {
      try {
        this.newsService.getDefaultSearch(this.parentRef.user.id).then(
          res => {
            this.defaultSearch = res ?? "";
            if (this.defaultSearch && this.defaultSearch.trim()) {
              this.searchText = this.defaultSearch.trim();
              preventLoadNews = true;
              this.searchByKeyword();
            }
          });
      }
      catch (error) {
        this.defaultSearch = "";
      }  
    }
    if (!preventLoadNews) { 
      this.loadNews(); 
    }
  }
  async onReopen(inputs?: { [key: string]: any }) {
    const articleId = Number(inputs?.['articleId'] ?? 0);
    if (articleId > 0) {
      this.articleId = articleId;
      await this.openArticleById(articleId);
      return;
    }
    this.articleId = undefined;
    this.selectedArticle = undefined;
    await this.loadNews();
  }
  private async openArticleById(id: number) {
    this.startLoading();
    try {
      const article = await this.newsService.getArticle(id);
      if (!article) {
        this.newsArticles = { articles: [], totalResults: 0, status: Statuses.OK };
        this.totalResults = 0;
        this.totalPages = 1;
        this.parentRef?.showNotification("News article not found");
        return;
      }
      this.newsArticles = { articles: [article], totalResults: 1, status: Statuses.OK };
      this.totalResults = 1;
      this.totalPages = 1;
      this.selectedArticle = article;
      this.parentRef?.hideBodyOverflow();
    } catch {
      this.parentRef?.showNotification("Error fetching news article");
    } finally {
      this.stopLoading();
    }
  }
  async loadNews(data?: ArticlesResult) { 
    this.startLoading();
    try {
      if (data) {
        this.newsArticles = data;
        this.totalResults = data.totalResults || 0; 
        this.totalPages = Math.ceil(this.totalResults / this.pageSize) || 1; 
      } else {
        this.newsArticles = await this.newsService.getAllNews(this.currentPage, this.pageSize) as ArticlesResult;
        if (this.newsArticles) {
          this.totalResults = this.newsArticles.totalResults || 0;
          this.totalPages = Math.ceil(this.totalResults / this.pageSize) || 1;
        } else { 
          this.newsArticles = { articles: [], totalResults: 0, status: Statuses.OK };
          this.totalResults = 0;
          this.totalPages = 1;
          this.parentRef?.showNotification("No news data");
        }
      }
    } catch (e){ 
      this.newsArticles = { articles: [], totalResults: 0,   };
      this.totalResults = 0;
      this.totalPages = 1;
      this.parentRef?.showNotification("Error fetching news data");
    }
    if (this.newsList?.nativeElement) {
      this.newsList.nativeElement.scrollTo({ top: 0, behavior: 'smooth' });
    }
    this.stopLoading();
  }
  /** Search the news with the "Search news now" keywords. */
  async searchByKeyword(resetPage = true) {
    const keywords = (this.searchText ?? '').trim();
    this.activeKeywords = keywords;
    if (!keywords) {
      this.currentPage = 1;
      return await this.loadNews();
    }
    if (resetPage) this.currentPage = 1;
    this.startLoading();
    try {
      const response = await this.newsService.searchNews(
        keywords,
        this.currentPage,
        this.pageSize
      );
      if (response == null) {
        this.stopLoading();
        this.parentRef?.showNotification("Error fetching news data");
        return;
      }
      await this.loadNews(response);
    } catch {
      this.stopLoading();
      this.parentRef?.showNotification("Error fetching news data");
    }
  }

  /** Apply the menu search box and close the menu. */
  searchFromMenu() {
    if (this.searchKeywords?.nativeElement) {
      this.searchText = this.searchKeywords.nativeElement.value;
    }
    this.searchByKeyword();
    this.closeMenuPanel();
  }

  nextPage() {
    if (this.currentPage < this.totalPages) {
      this.currentPage++;
      if (this.activeKeywords) {
        this.searchByKeyword(false);
      } else {
        this.loadNews();
      }
    }
  }
  previousPage() {
    if (this.currentPage > 1) {
      this.currentPage--;
      if (this.activeKeywords) {
        this.searchByKeyword(false);
      } else {
        this.loadNews();
      }
    }
  }
  openSource(url: string) {
    this.selectedArticle = undefined;
    this.parentRef?.visitExternalLink(url);  
  }
  closeArticle() {
    this.selectedArticle = undefined;
    this.parentRef?.closeOverlay();
  }
  showArticle(article: Article) {
    if (this.selectedArticle) {
      this.selectedArticle = undefined;
      return;
    }
    this.parentRef?.showOverlay();
    this.selectedArticle = article;
  } 
  private isPlanNotice(value: string | null | undefined): boolean {
    if (!value) return false;
    const trimmed = value.trim();
    return trimmed.length <= 120 && /ONLY AVAILABLE IN (PAID|CORPORATE) PLANS/i.test(trimmed);
  }
  /** Best available article text: full content, then the free short description. */
  getArticleHeader(article: Article): string {
    const content = article?.content?.trim();
    if (content && !this.isPlanNotice(content)) return content;
    const description = article?.description?.trim();
    if (description && !this.isPlanNotice(description)) return description;
    return '';
  }
  showArticleDescription(article: Article): boolean {
    const description = article?.description?.trim();
    if (!description || this.isPlanNotice(description)) return false;
    return description !== this.getArticleHeader(article).trim();
  }
  getAuthors(article: Article): string {
    if (!article.author || article.author === '') {
      return 'Unknown';
    } else {
      const authors = article.author.split(',').map(author => author.trim());
      return authors.join(', ');
    }
  } 
  saveDefaultSearch() {
    const text = this.defaultSearchInput?.nativeElement.value ?? '';
    this.defaultSearch = text;
    if (this.parentRef?.user?.id) {
      this.newsService.saveDefaultSearch(this.parentRef.user.id, text).then(res => {
        if (res) { 
          this.parentRef?.showNotification(res);
        }
      });
    } else {
      this.parentRef?.showNotification("Log in to save keywords.");
    }
  }
  saveArticle(article: Article) {
    if (this.parentRef?.user?.id) {
      let text = article.title + "\n" + this.getArticleHeader(article) + "\n" + article.url;
      this.notepadService.addNote(this.parentRef.user.id, text).then(res => { 
        this.parentRef?.createComponent("Notepad", { "inputtedSearch": text });  
      }); 
    }
  }
}
