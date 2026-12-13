import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NewsComponent } from './news.component';
import { NewsService } from '../../services/news.service';
import { Article } from '../../services/datacontracts/news/news-data';

describe('NewsComponent', () => {
  let component: NewsComponent;
  let fixture: ComponentFixture<NewsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [NewsComponent],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(NewsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens the article selected by the route id', async () => {
    const news = TestBed.inject(NewsService);
    const article = {
      id: 42,
      title: 'A headline',
      description: 'A description',
      url: 'https://example.com/story',
      source: null,
      author: '',
      content: '',
      urlToImage: '',
      publishedAt: null,
    } as Article;
    spyOn(news, 'getArticle').and.resolveTo(article);

    const directFixture = TestBed.createComponent(NewsComponent);
    const direct = directFixture.componentInstance;
    direct.articleId = 42;
    await direct.ngOnInit();

    expect(news.getArticle).toHaveBeenCalledWith(42);
    expect(direct.selectedArticle).toBe(article);
    expect(direct.newsArticles?.articles.length).toBe(1);
  });
});
