import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { ChildComponent } from '../child.component';
import { AppComponent } from '../app.component';
import { UserService } from '../../services/user.service';
import { TrophyAward } from '../../services/datacontracts/user/trophy-award';

@Component({
  selector: 'app-today-trophies',
  templateUrl: './today-trophies.component.html',
  styleUrl: './today-trophies.component.css',
  standalone: false
})
export class TodayTrophiesComponent extends ChildComponent implements OnInit {
  @Input() inputtedParentRef?: AppComponent;
  @Output() hasData = new EventEmitter<boolean>();

  awards: TrophyAward[] = [];
  loadError: string | null = null;
  loading = false;

  constructor(private userService: UserService) { super(); }

  async ngOnInit() {
    await this.loadTodaysTrophies();
  }

  async loadTodaysTrophies() {
    this.loadError = null;
    this.loading = true;
    try {
      this.awards = await this.userService.getTrophiesToday();
    } catch (e) {
      console.error('Failed to load trophies awarded today', e);
      this.awards = [];
      this.loadError = 'Failed to load trophies.';
    } finally {
      this.loading = false;
      try { this.hasData.emit((this.awards?.length ?? 0) > 0); } catch { }
    }
  }
}
