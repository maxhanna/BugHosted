import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { AppComponent } from '../app.component';
import { User } from '../../services/datacontracts/user/user';

@Component({
  selector: 'app-title-bar',
  templateUrl: './title-bar.component.html',
  styleUrls: ['./title-bar.component.css'],
  standalone: false
})
export class TitleBarComponent implements OnInit, OnChanges {
  @Input() inputtedParentRef: AppComponent | undefined;
  @Input() title: string | undefined;
  @Input() showTitle: boolean = true;
  @Input() hasNotifications: boolean = false;
  @Input() showNotifications?: boolean;
  @Input() hasSearch: boolean = false;
  @Input() showSearch?: boolean;
  @Input() hasClose: boolean = true;
  @Input() showClose?: boolean;
  @Input() hasMenu: boolean = true;
  @Input() showMenu?: boolean;
  @Input() hasBack: boolean = false;
  @Input() showBack?: boolean;
  @Input() hasHelp: boolean = false;
  @Input() showHelp?: boolean;
  @Input() hasRefresh: boolean = false;
  @Input() showRefresh?: boolean = false;
  private showRefreshIsBound = false;
  @Input() usePointerDown: boolean = false;
  @Input() font?: string;
  // Optional clickable @user tags appended to the title (e.g. chat partners).
  // When provided, the title text is the static prefix and each user renders as
  // a clickable @name link in the title bar itself.
  @Input() titleUsers?: User[];
  // Optional small pill rendered right after the title (e.g. "👮 Moderator" in
  // chat) so users can see at a glance they hold a role for the open room.
  @Input() badge?: string;
  @Input() badgeTitle?: string;
  @Output() titleUserClicked = new EventEmitter<User>();
  @Output() closeClicked = new EventEmitter<any>();
  @Output() menuClicked = new EventEmitter<any>();
  @Output() helpClicked = new EventEmitter<any>();
  @Output() searchClicked = new EventEmitter<any>();
  @Output() refreshClicked = new EventEmitter<any>();
  @Output() backClicked = new EventEmitter<any>();
  @Output() notificationRead = new EventEmitter<any>();

  numberOfItems = 1 as SlotNumber;
  classes = "";
  fullyLoaded = false;
  // Last title value pushed to the document <head>. ngOnChanges fires on EVERY
  // input change (some parents rebind fresh arrays/strings each CD tick), and
  // replacePageTitleAndDescription performs ~16 querySelector meta updates per
  // call — so only touch <head> when the title text actually changed.
  private _lastMetaTitle: string | null = null;

  ngOnInit(): void {
    this.initialize();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['showRefresh']) this.showRefreshIsBound = true;
    this.initialize();
  }

  private initialize(): void {
    this.hasMenu = this.isShowMenuBound;
    this.hasClose = this.isCloseButtonBound;
    this.hasHelp = this.isShowHelpBound;
    this.hasBack = this.isBackButtonBound;
    this.hasSearch = this.isShowSearchBound;
    if (!this.inputtedParentRef && this.hasNotifications) {
      this.hasNotifications = false;
    }
    this.fullyLoaded = true;
    if ((this.showMenu === undefined) && this.hasMenu) {
      this.showMenu = true;
    }
    if ((this.showClose === undefined) && this.hasClose) {
      this.showClose = true;
    }
    if ((this.showHelp === undefined) && this.hasHelp) {
      this.showHelp = true;
    }

    if ((this.showBack === undefined) && this.hasBack) {
      this.showBack = true;
    }
    if (this.hasBack) {
      this.showBack = false;
    }
    if ((this.showSearch === undefined) && this.hasSearch) {
      this.showSearch = true;
    }
    // Show the refresh button only when the parent asks for it. A bound
    // (refreshClicked) output alone is not a reason to show it.
    if (!this.showRefreshIsBound) {
      this.showRefresh = this.hasRefresh;
    }
    if ((this.showNotifications === undefined) && this.hasNotifications) {
      this.showNotifications = true;
    }
    // reset cached classes so titleSpanClass recalculates
    this.classes = "";

    if (this.inputtedParentRef && this.title) {
      if (this.title !== this._lastMetaTitle) {
        this._lastMetaTitle = this.title;
        setTimeout(() => { if (this.inputtedParentRef && this.title) { this.inputtedParentRef.replacePageTitleAndDescription(this.title, this.title); } }, 1);
      }
    }
  }

  notificationReadEmitted(): void {
    this.notificationRead.emit();
  }

  get isShowMenuBound(): boolean {
    return (this.menuClicked?.observers?.length ?? 0) > 0;
  }

  get isShowSearchBound(): boolean {
    return (this.searchClicked?.observers?.length ?? 0) > 0;
  }

  get isBackButtonBound(): boolean {
    return (this.backClicked?.observers?.length ?? 0) > 0;
  }

  get isShowHelpBound(): boolean {
    return (this.helpClicked?.observers?.length ?? 0) > 0;
  }

  get isCloseButtonBound(): boolean {
    return (this.closeClicked?.observers?.length ?? 0) > 0;
  }

  get notificationIconSlot(): SlotNumber {
    if (this.numberOfItems === 0) {
      return 0;
    }
    let tmpNumberOfItems = this.numberOfItems as SlotNumber;
    if (this.showNotifications) {
      tmpNumberOfItems = Math.max(0, tmpNumberOfItems - 1) as SlotNumber;
    }
    if (this.hasBack && (!this.showBack)) {
      tmpNumberOfItems = Math.max(0, tmpNumberOfItems - 1) as SlotNumber;
    }
    if (this.hasClose && !this.showClose) {
      tmpNumberOfItems = Math.max(0, tmpNumberOfItems - 1) as SlotNumber;
    }
    if (this.hasRefresh && !this.showRefresh) {
      tmpNumberOfItems = Math.max(0, tmpNumberOfItems - 1) as SlotNumber;
    }
    if (this.hasMenu && !this.showMenu) {
      tmpNumberOfItems = Math.max(0, tmpNumberOfItems - 1) as SlotNumber;
    }
    if (this.hasSearch && !this.showSearch) {
      tmpNumberOfItems = Math.max(0, tmpNumberOfItems - 1) as SlotNumber;
    }
    // console.log(`
    //   Calculated notification icon slot: ${tmpNumberOfItems} 
    //   based on numberOfItems: ${this.numberOfItems}
    //   showNotifications: ${this.showNotifications},
    //   hasBack: ${this.hasBack}, 
    //   showBack: ${this.showBack}, 
    //   previousComponent: ${this.previousComponent},
    //   hasClose: ${this.hasClose}, 
    //   showClose: ${this.showClose},
    //   hasRefresh: ${this.hasRefresh}, 
    //   showRefresh: ${this.showRefresh},
    //   hasMenu: ${this.hasMenu}, 
    //   showMenu: ${this.showMenu},
    //   hasSearch: ${this.hasSearch}, 
    //   showSearch: ${this.showSearch},
    //   showTitle: ${this.showTitle},
    //   title: ${this.title},
    //   showHelp: ${this.showHelp},
    //   hasHelp: ${this.hasHelp}
    // `);
    return tmpNumberOfItems as SlotNumber;
  }

  get titleSpanClass(): string {
    if (!this.fullyLoaded) {
      return "";
    }
    if (this.classes) {
      return this.classes;
    }
    const classes = ["titleSpan"];
    this.numberOfItems = 0;
    if (this.hasSearch) {
      this.numberOfItems++;
    }
    if (this.hasNotifications) {
      this.numberOfItems++;
    }
    if (this.hasMenu) {
      this.numberOfItems++;
    }
    if (this.hasClose) {
      this.numberOfItems++;
    }
    if (this.hasBack) {
      this.numberOfItems++;
    }
    if (this.hasHelp) {
      this.numberOfItems++;
    }
    classes.push(`sizeOf${this.numberOfItems}`);
    this.classes = classes.join(' ');
    return this.classes;
  }

  get searchRight(): string {
    if (!this.showSearch) return '0px';
    let count = 0;
    // Controls typically rendered on the right side
    if (this.showMenu) count++;
    if (this.showClose) count++;
    if (this.showRefresh) count++;
    if (this.showBack) count++;
    if (this.showHelp) count++;
    const px = (count * 50) + (count * 3.25);
    return `${px}px`;
  }
}

type SlotNumber = 0 | 1 | 2 | 3 | 4 | 5;