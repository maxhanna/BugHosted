import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ComponentRef,
  HostListener,
  OnInit,
  Type,
  ViewChild,
  ViewContainerRef,
  createNgModuleRef,
} from "@angular/core";
import { NavigationEnd, Router, RouterOutlet } from "@angular/router";
import { Location } from "@angular/common";
import { CalendarComponent } from "./calendar/calendar.component";
import { FavouritesComponent } from "./favourites/favourites.component";
import { WeatherComponent } from "./weather/weather.component";
import { FileComponent } from "./file/file.component";
import { TodoComponent } from "./todo/todo.component";
import { ContactsComponent } from "./contacts/contacts.component";
import { NotepadComponent } from "./notepad/notepad.component";
import { DiaryComponent } from "./diary/diary.component";
import { MusicComponent } from "./music/music.component";
import { MovieComponent } from "./movie/movie.component";
import { UserComponent } from "./user/user.component";
import { MenuItem } from "../services/datacontracts/user/menu-item";
import { MemeComponent } from "./meme/meme.component";
import { SocialComponent } from "./social/social.component";
import { NewsComponent } from "./news/news.component";
import { NavigationComponent } from "./navigation/navigation.component";
import { WordlerComponent } from "./wordler/wordler.component";
import { UpdateUserSettingsComponent } from "./update-user-settings/update-user-settings.component";
import { ArrayComponent } from "./array/array.component";
import { NexusComponent } from "./nexus/nexus.component";
import { MetaComponent } from "./meta/meta.component";
import { User } from "../services/datacontracts/user/user";
import { ModalComponent } from "./modal/modal.component";
import { NotificationsComponent } from "./notifications/notifications.component";
import { UserService } from "../services/user.service";
import { SessionVault } from "../services/session-vault.service";
import { HostAiComponent } from "./host-ai/host-ai.component";
import { DomSanitizer, Meta, Title } from "@angular/platform-browser";
import { MediaViewerComponent } from "./media-viewer/media-viewer.component";
import { ThemesComponent } from "./themes/themes.component";
import { FileEntry } from "../services/datacontracts/file/file-entry";
import { CrawlerComponent } from "./crawler/crawler.component";
import { CrawlerService } from "../services/crawler.service";
import { FavouriteService } from "../services/favourite.service";
import { FileService } from "../services/file.service";
import { TopComponent } from "./top/top.component";
import { PollService } from "../services/poll.service";
import { MastermindComponent } from "./mastermind/mastermind.component";
import { ArtComponent } from "./art/art.component";
import { EnderComponent } from "./ender/ender.component";
import { BonesComponent } from "./bones/bones.component";
import { YoutubeVideo } from "../services/datacontracts/youtube";
import { SigIntComponent } from "./sig-int/sig-int.component";
import { linkPlaceMentionsInText } from "./globe/place-mentions";
import { UserEventsComponent } from "./user-events/user-events.component";
import { PlanterComponent } from "./planter/planter.component";
import { WeaverComponent } from "./weaver/weaver.component";
import { RecipeComponent } from "./recipe/recipe.component";
import { PaintComponent } from "./paint/paint.component";
import { ModeratorComponent } from "./moderator/moderator.component";
import { UserEventService } from "../services/user-event.service";
import { ConversionComponent } from "./conversion/conversion.component";
import { ChatService } from "../services/chat.service";
import { PublicChatInfo } from "../services/datacontracts/moderator/moderator";
import { GetChatThemeResponse } from "../services/datacontracts/chat/chat-theme";
import { SpaceEvolvesComponent } from "./space-evolves/space-evolves.component";
import { MtgArenaComponent } from "./mtg-arena/mtg-arena.component";
import { EbooksComponent } from "./ebooks/ebooks.component";

export const APP_COMPONENT_NAMES = [
  "Navigation",
  "Favourites",
  "Calendar",
  "Weather",
  "Files",
  "Todo",
  "Music",
  "Movie",
  "Notepad",
  "Diary",
  "Contacts",
  "Array",
  "Bug-Wars",
  "Meta-Bots",
  "Wordler",
  "Mastermind",
  "Art",
  "SigInt",
  "News",
  "User",
  "Social",
  "HostAi",
  "Theme",
  "MediaViewer",
  "Crawler",
  "Meme",
  "Top100",
  "Ender",
  "Bones",
  "MTG-Arena",
  "Space: Evolves",
  "SpaceEvolves",
  "Planter",
  "Weaver",
  "Recipe",
  "eBooks",
  "Notifications",
  "UpdateUserSettings",
  "User-Events",
  "Paint",
  "Moderator",
  "Diary",
  "Conversion",
  "Marbles",
  "Emulator",
  "Chat",
  "DigCraft",
  "GrandTheft",
  "Racing",
  "Crypto-Hub",
  "D2Survivors",
] as const;
export type AppComponentName = (typeof APP_COMPONENT_NAMES)[number];
export function isAppComponentName(value: string): value is AppComponentName {
  return (APP_COMPONENT_NAMES as readonly string[]).includes(value);
}
/** Components that have a real router URL, so generated links are real
 *  anchors with an href (middle click and ctrl click open them in a new tab). */
const COMPONENT_ROUTES: Readonly<Record<string, string>> = {
  Meme: "/Memes",
  Social: "/Social",
  News: "/News",
  User: "/User",
  Chat: "/Chat",
  Files: "/File",
  Wordler: "/Wordler",
  Array: "/Array",
  Crawler: "/Crawler",
  Emulator: "/Emulator",
  Top100: "/Top",
  Ender: "/Ender",
  Bones: "/Bones",
  DigCraft: "/DigCraft",
  Mastermind: "/Mastermind",
  SigInt: "/SigInt",
  "Space: Evolves": "/Space-Evolves",
  SpaceEvolves: "/Space-Evolves",
  Racing: "/Racing",
  "MTG-Arena": "/MTG-Arena",
  GrandTheft: "/GrandTheft",
  D2Survivors: "/D2",
  Planter: "/Planter",
  eBooks: "/eBooks",
  Marbles: "/Marbles",
  Paint: "/Paint",
  "User-Events": "/User-Events",
  "Crypto-Hub": "/Crypto",
  HostAi: "/HostAi",
  Recipe: "/Recipe",
  Diary: "/Diary",
  Conversion: "/Conversion",
  Moderator: "/Moderator",
  Notifications: "/Notifications",
  Calendar: "/Calendar",
  Music: "/Music",
  Movie: "/Movie",
  "Bug-Wars": "/War",
  "Meta-Bots": "/Meta",
  Weaver: "/Weaver",
};

@Component({
  selector: "app-root",
  templateUrl: "./app.component.html",
  styleUrl: "./app.component.css",
  standalone: false,
})
export class AppComponent implements OnInit, AfterViewInit {
  user: User | undefined = undefined;
  @ViewChild("viewContainerRef", { read: ViewContainerRef })
  VCR!: ViewContainerRef;
  @ViewChild("outlet") outlet!: RouterOutlet;
  @ViewChild(NavigationComponent) navigationComponent?: NavigationComponent;
  @ViewChild(ModalComponent) modalComponent!: ModalComponent;
  @ViewChild(MediaViewerComponent)
  userTagPopupMediaViewer!: MediaViewerComponent;
  notifications: string[] = [];
  isDesktop: boolean =
    typeof window !== "undefined" ? window.innerWidth >= 1024 : false;
  excludedExtendedNavigationComponents: string[] = [
    "EmulatorComponent",
    "NexusComponent",
    "BonesComponent",
    "EnderComponent",
    "DigCraftComponent",
    "MtgArenaComponent",
    "GrandTheftComponent",
    "RacingComponent",
    "D2SurvivorsComponent",
    "SpaceEvolvesComponent",
    "MarblesComponent",
    "MetaComponent",
    "UpdateUserSettingsComponent",
    "MediaViewerComponent",
  ];
  unflexedNavigationComponents: string[] = [
    "EmulatorComponent",
    "ChatComponent",
    "NotepadComponent",
    "DiaryComponent",
  ];
  centeredComponents: string[] = [
    "CalendarComponent",
    "WeatherComponent",
    "MastermindComponent",
    "WordlerComponent",
    "ArrayComponent",
    "NexusComponent",
    "ThemesComponent",
  ];
  showMainContent = true;
  isModalOpen = false;
  isModal = true;
  isLeftPanelHidden = false;
  leftPanelWidth = 0;
  leftPanelCollapsedWidth = 36;
  minLeftPanelWidth = 180;
  maxLeftPanelWidth = 260;
  isModalCloseVisible = true;
  isShowingYoutubePopup = false;
  youtubePopupVideoIds: string[] = [];
  youtubePopupIndex = 0;
  isShowingOverlay = false;
  pictureSrcs: {
    key: string;
    value: string;
    type: string;
    extension: string;
  }[] = [];
  userCache: User[] = [];
  fileCache: FileEntry[] = [];
  isNavigationInitialized: boolean = false;
  debounceTimer: any;
  originalWeatherIcon = "☀️";
  child_unique_key: number = 0;
  selectedUsername: string | null = null;
  currentComponent: string = "";
  currentComponentParameters?: { [key: string]: any };
  emojiMap: { [key: string]: string } = {
    "<3": "❤️",
    ":blush:": "😊",
    ":smiley:": "😃",
    ":)": "🙂",
    ":-)": "🙂",
    ":smile:": "😄",
    ":grin:": "😁",
    ":fire:": "🔥",
    ":D": "😁",
    ":-D": "😁",
    ":laughing:": "😆",
    ":sweat_smile:": "😅",
    ":joy:": "😂",
    ":rofl:": "🤣",
    ":relaxed:": "☺️",
    ":yum:": "😋",
    ":sunglasses:": "😎",
    ":heart_eyes:": "😍",
    ":kissing_heart:": "😘",
    ":kissing:": "😗",
    ":kissing_smiling_eyes:": "😙",
    ":kissing_closed_eyes:": "😚",
    ":stuck_out_tongue:": "😛",
    ":stuck_out_tongue_winking_eye:": "😜",
    ":stuck_out_tongue_closed_eyes:": "😝",
    ":money_mouth_face:": "🤑",
    ":hugging_face:": "🤗",
    ":nerd_face:": "🤓",
    ":thinking_face:": "🤔",
    ":zipper_mouth_face:": "🤐",
    ":raised_eyebrow:": "🤨",
    ":neutral_face:": "😐",
    ":expressionless:": "😑",
    ":no_mouth:": "😶",
    ":smirk:": "😏",
    ":unamused:": "😒",
    ":roll_eyes:": "🙄",
    ":grimacing:": "😬",
    ":lying_face:": "🤥",
    ":relieved:": "😌",
    ":pensive:": "😔",
    ":sleepy:": "😪",
    ":drooling_face:": "🤤",
    ":sleeping:": "😴",
    ":mask:": "😷",
    ":face_with_thermometer:": "🤒",
    ":face_with_head_bandage:": "🤕",
    ":nauseated_face:": "🤢",
    ":face_vomiting:": "🤮",
    ":sneezing_face:": "🤧",
    ":hot_face:": "🥵",
    ":cold_face:": "🥶",
    ":woozy_face:": "🥴",
    ":dizzy_face:": "😵",
    ":exploding_head:": "🤯",
    ":cowboy_hat_face:": "🤠",
    ":partying_face:": "🥳",
    ":disguised_face:": "🥸",
    ":smiling_face_with_tear:": "🥲",
    ":shushing_face:": "🤫",
    ":face_with_symbols_on_mouth:": "🤬",
    ":face_with_hand_over_mouth:": "🤭",
    ":face_with_monocle:": "🧐",
    ":star_struck:": "🤩",
    ":zany_face:": "🤪",
    ":face_with_raised_eyebrow:": "🤨",
    ":face_with_spiral_eyes:": "😵‍💫",
    ":face_with_peeking_eye:": "🫣",
    ":saluting_face:": "🫡",
    ":face_with_diagonal_mouth:": "🫤",
    ":dotted_line_face:": "🫥",
    ":face_with_open_eyes_and_hand_over_mouth:": "🫢",
    ":face_with_open_mouth:": "😮",
    ":face_with_rolling_eyes:": "🙄",
    ":face_with_steam_from_nose:": "😤",
    ":face_with_medical_mask:": "😷",
    ":face_with_crossed_out_eyes:": "😵‍💫",
    ":wave:": "👋",
    ":raised_hand:": "✋",
    ":raised_back_of_hand:": "🤚",
    ":hand_with_fingers_splayed:": "🖐️",
    ":vulcan_salute:": "🖖",
    ":ok_hand:": "👌",
    ":pinching_hand:": "🤏",
    ":victory_hand:": "✌️",
    ":crossed_fingers:": "🤞",
    ":love_you_gesture:": "🤟",
    ":sign_of_the_horns:": "🤘",
    ":call_me_hand:": "🤙",
    ":point_left:": "👈",
    ":point_right:": "👉",
    ":point_up:": "☝️",
    ":point_down:": "👇",
    ":middle_finger:": "🖕",
    ":thumbsup:": "👍",
    ":thumbsdown:": "👎",
    ":raised_fist:": "✊",
    ":fist:": "👊",
    ":fist_left:": "🤛",
    ":fist_right:": "🤜",
    ":clap:": "👏",
    ":open_hands:": "👐",
    ":palms_up_together:": "🤲",
    ":handshake:": "🤝",
    ":pray:": "🙏",
    ":writing_hand:": "✍️",
    ":crayon:": "✏️",
    ":nail_care:": "💅",
    ":selfie:": "🤳",
    ":muscle:": "💪",
    ":mechanical_arm:": "🦾",
    ":mechanical_leg:": "🦿",
    ":leg:": "🦵",
    ":foot:": "🦶",
    ":ear:": "👂",
    ":nose:": "👃",
    ":brain:": "🧠",
    ":tooth:": "🦷",
    ":bone:": "🦴",
    ":eyes:": "👀",
    ":eye:": "👁️",
    ":tongue:": "👅",
    ":lips:": "👄",
    ":baby:": "👶",
    ":child:": "🧒",
    ":boy:": "👦",
    ":girl:": "👧",
    ":adult:": "🧑",
    ":person:": "🧑",
    ":man:": "👨",
    ":woman:": "👩",
    ":older_adult:": "🧓",
    ":older_man:": "👴",
    ":older_woman:": "👵",
    ":blonde_person:": "👱",
    ":bearded_person:": "🧔",
    ":man_with_beard:": "🧔‍♂️",
    ":woman_with_beard:": "🧔‍♀️",
    ":red_haired_person:": "👨‍🦰",
    ":curly_haired_person:": "👨‍🦱",
    ":bald_person:": "👨‍🦲",
    ":white_haired_person:": "👨‍🦳",
    ":person_in_tuxedo:": "🤵",
    ":bride_with_veil:": "👰",
    ":pregnant_woman:": "🤰",
    ":breast_feeding:": "🤱",
    ":angel:": "👼",
    ":santa:": "🎅",
    ":mrs_claus:": "🤶",
    ":mage:": "🧙",
    ":fairy:": "🧚",
    ":vampire:": "🧛",
    ":merperson:": "🧜",
    ":elf:": "🧝",
    ":genie:": "🧞",
    ":zombie:": "🧟",
    ":person_frowning:": "🙍",
    ":person_pouting:": "🙎",
    ":person_gesturing_no:": "🙅",
    ":person_gesturing_ok:": "🙆",
    ":person_tipping_hand:": "💁",
    ":person_raising_hand:": "🙋",
    ":deaf_person:": "🧏",
    ":person_bowing:": "🙇",
    ":person_facepalming:": "🤦",
    ":person_shrugging:": "🤷",
    ":person_standing:": "🧍",
    ":person_kneeling:": "🧎",
    ":person_running:": "🏃",
    ":person_walking:": "🚶",
    ":person_lifting_weights:": "🏋️",
    ":person_cycling:": "🚴",
    ":person_swimming:": "🏊",
    ":person_playing_water_polo:": "🤽",
    ":person_playing_handball:": "🤾",
    ":person_juggling:": "🤹",
    ":person_in_lotus_position:": "🧘",
    ":person_in_steamy_room:": "🧖",
    ":person_climbing:": "🧗",
    ":person_in_motorized_wheelchair:": "🦽",
    ":person_in_manual_wheelchair:": "🦼",
    ":person_with_probing_cane:": "🦯",
    ":person_with_white_cane:": "🦯",
    ":person_with_crown:": "🫅",
    ":person_with_veil:": "👰",
    ":superhero:": "🦸",
    ":supervillain:": "🦹",
    ":ninja:": "🥷",
    ":construction_worker:": "👷",
    ":guard:": "💂",
    ":detective:": "🕵️",
    ":health_worker:": "🧑‍⚕️",
    ":farmer:": "🧑‍🌾",
    ":cook:": "🧑‍🍳",
    ":student:": "🧑‍🎓",
    ":singer:": "🧑‍🎤",
    ":artist:": "🧑‍🎨",
    ":teacher:": "🧑‍🏫",
    ":factory_worker:": "🧑‍🏭",
    ":technologist:": "🧑‍💻",
    ":office_worker:": "🧑‍💼",
    ":mechanic:": "🧑‍🔧",
    ":scientist:": "🧑‍🔬",
    ":astronaut:": "🧑‍🚀",
    ":firefighter:": "🧑‍🚒",
    ":pilot:": "🧑‍✈️",
    ":judge:": "🧑‍⚖️",
    ":person_with_heart:": "💑",
    ":couple_with_heart:": "💏",
    ":two_men_holding_hands:": "👬",
    ":two_women_holding_hands:": "👭",
    ":family:": "👪",
    ":people_hugging:": "🫂",
    ":footprints:": "👣",
    ":monkey_face:": "🐵",
    ":monkey:": "🐒",
    ":gorilla:": "🦍",
    ":orangutan:": "🦧",
    ":dog:": "🐶",
    ":cat:": "🐱",
    ":mouse:": "🐭",
    ":hamster:": "🐹",
    ":rabbit:": "🐰",
    ":fox:": "🦊",
    ":bear:": "🐻",
    ":panda:": "🐼",
    ":polar_bear:": "🐻‍❄️",
    ":koala:": "🐨",
    ":tiger:": "🐯",
    ":lion:": "🦁",
    ":cow:": "🐮",
    ":pig:": "🐷",
    ":frog:": "🐸",
    ":squid:": "🦑",
    ":octopus:": "🐙",
    ":shrimp:": "🦐",
    ":crab:": "🦀",
    ":lobster:": "🦞",
    ":blowfish:": "🐡",
    ":tropical_fish:": "🐠",
    ":fish:": "🐟",
    ":dolphin:": "🐬",
    ":whale:": "🐋",
    ":shark:": "🦈",
    ":crocodile:": "🐊",
    ":turtle:": "🐢",
    ":snake:": "🐍",
    ":dragon_face:": "🐲",
    ":dragon:": "🐉",
    ":sauropod:": "🦕",
    ":t-rex:": "🦖",
    ":whale2:": "🐋",
    ":seal:": "🦭",
    ":fly:": "🪰",
    ":worm:": "🪱",
    ":bug:": "🐛",
    ":ant:": "🐜",
    ":honeybee:": "🐝",
    ":beetle:": "🪲",
    ":ladybug:": "🐞",
    ":cricket:": "🦗",
    ":cockroach:": "🪳",
    ":spider:": "🕷️",
    ":scorpion:": "🦂",
    ":mosquito:": "🦟",
    ":microbe:": "🦠",
    ":bouquet:": "💐",
    ":cherry_blossom:": "🌸",
    ":white_flower:": "💮",
    ":rosette:": "🏵️",
    ":rose:": "🌹",
    ":wilted_flower:": "🥀",
    ":hibiscus:": "🌺",
    ":sunflower:": "🌻",
    ":blossom:": "🌼",
    ":tulip:": "🌷",
    ":seedling:": "🌱",
    ":potted_plant:": "🪴",
    ":evergreen_tree:": "🌲",
    ":deciduous_tree:": "🌳",
    ":palm_tree:": "🌴",
    ":cactus:": "🌵",
    ":ear_of_rice:": "🌾",
    ":herb:": "🌿",
    ":shamrock:": "☘️",
    ":four_leaf_clover:": "🍀",
    ":maple_leaf:": "🍁",
    ":fallen_leaf:": "🍂",
    ":leaves:": "🍃",
    ":mushroom:": "🍄",
    ":chestnut:": "🌰",
    ":coral:": "🪸",
    ":shell:": "🐚",
    ":rock:": "🪨",
    ":wood:": "🪵",
    ":feather:": "🪶",
    ":paw_prints:": "🐾",
    ":green_apple:": "🍏",
    ":red_apple:": "🍎",
    ":pear:": "🍐",
    ":tangerine:": "🍊",
    ":lemon:": "🍋",
    ":banana:": "🍌",
    ":watermelon:": "🍉",
    ":grapes:": "🍇",
    ":strawberry:": "🍓",
    ":melon:": "🍈",
    ":cherries:": "🍒",
    ":peach:": "🍑",
    ":mango:": "🥭",
    ":pineapple:": "🍍",
    ":coconut:": "🥥",
    ":kiwi_fruit:": "🥝",
    ":tomato:": "🍅",
    ":eggplant:": "🍆",
    ":avocado:": "🥑",
    ":broccoli:": "🥦",
    ":leafy_green:": "🥬",
    ":cucumber:": "🥒",
    ":hot_pepper:": "🌶️",
    ":corn:": "🌽",
    ":carrot:": "🥕",
    ":garlic:": "🧄",
    ":onion:": "🧅",
    ":potato:": "🥔",
    ":sweet_potato:": "🍠",
    ":croissant:": "🥐",
    ":baguette_bread:": "🥖",
    ":bread:": "🍞",
    ":pretzel:": "🥨",
    ":cheese:": "🧀",
    ":egg:": "🥚",
    ":cooking:": "🍳",
    ":pancakes:": "🥞",
    ":waffle:": "🧇",
    ":bacon:": "🥓",
    ":cut_of_meat:": "🥩",
    ":poultry_leg:": "🍗",
    ":meat_on_bone:": "🍖",
    ":hotdog:": "🌭",
    ":hamburger:": "🍔",
    ":fries:": "🍟",
    ":pizza:": "🍕",
    ":sandwich:": "🥪",
    ":taco:": "🌮",
    ":burrito:": "🌯",
    ":stuffed_flatbread:": "🥙",
    ":falafel:": "🧆",
    ":shallow_pan_of_food:": "🥘",
    ":stew:": "🍲",
    ":bowl_with_spoon:": "🥣",
    ":green_salad:": "🥗",
    ":popcorn:": "🍿",
    ":butter:": "🧈",
    ":salt:": "🧂",
    ":canned_food:": "🥫",
    ":bento:": "🍱",
    ":rice_cracker:": "🍘",
    ":rice_ball:": "🍙",
    ":rice:": "🍚",
    ":curry:": "🍛",
    ":ramen:": "🍜",
    ":spaghetti:": "🍝",
    ":oden:": "🍢",
    ":sushi:": "🍣",
    ":fried_shrimp:": "🍤",
    ":fish_cake:": "🍥",
    ":moon_cake:": "🥮",
    ":dango:": "🍡",
    ":dumpling:": "🥟",
    ":fortune_cookie:": "🥠",
    ":takeout_box:": "🥡",
    ":icecream:": "🍦",
    ":shaved_ice:": "🍧",
    ":ice_cream:": "🍨",
    ":doughnut:": "🍩",
    ":cookie:": "🍪",
    ":birthday:": "🎂",
    ":cake:": "🍰",
    ":cupcake:": "🧁",
    ":pie:": "🥧",
    ":chocolate_bar:": "🍫",
    ":candy:": "🍬",
    ":lollipop:": "🍭",
    ":custard:": "🍮",
    ":honey_pot:": "🍯",
    ":baby_bottle:": "🍼",
    ":glass_of_milk:": "🥛",
    ":coffee:": "☕",
    ":tea:": "🍵",
    ":sake:": "🍶",
    ":champagne:": "🍾",
    ":wine_glass:": "🍷",
    ":cocktail:": "🍸",
    ":tropical_drink:": "🍹",
    ":beer:": "🍺",
    ":beers:": "🍻",
    ":clinking_glasses:": "🥂",
    ":tumbler_glass:": "🥃",
    ":cup_with_straw:": "🥤",
    ":bubble_tea:": "🧋",
    ":beverage_box:": "🧃",
    ":mate:": "🧉",
    ":ice_cube:": "🧊",
    ":chopsticks:": "🥢",
    ":fork_and_knife_with_plate:": "🍽️",
    ":fork_and_knife:": "🍴",
    ":spoon:": "🥄",
    ":knife:": "🔪",
    ":amphora:": "🏺",
    ":grinning:": "😀",
    ":wink:": "😉",
    ";)": "😉",
    ";-)": "😉",
    ":confused:": "😕",
    ":upside_down_face:": "🙃",
    ":disappointed:": "😞",
    ":frowning:": "🙁",
    ":persevere:": "😣",
    ":confounded:": "😖",
    ":fearful:": "😨",
    ":cold_sweat:": "😰",
    ":scream:": "😱",
    ":angry:": "😡",
    ":rage:": "😡",
    ":cry:": "😢",
    ":sob:": "😭",
    ":joy_cat:": "😹",
    ":smiling_imp:": "😈",
    ":imp:": "👿",
    ":alien:": "👽",
    ":robot_face:": "🤖",
    ":wink2:": "😉",
    ":yawning_face:": "🥱",
    ":ghost:": "👻",
    ":clown_face:": "🤡",
    ":wolf:": "🐺",
    ":bee:": "🐝",
    ":butterfly:": "🦋",
    ":snail:": "🐌",
    ":flamingo:": "🦩",
    ":parrot:": "🦜",
    ":eagle:": "🦅",
    ":penguin:": "🐧",
    ":chicken:": "🐔",
    ":duck:": "🦆",
    ":swan:": "🦢",
    ":owl:": "🦉",
    ":bat:": "🦇",
    ":camel:": "🐪",
    ":llama:": "🦙",
    ":zebra:": "🦓",
    ":horse:": "🐎",
    ":unicorn:": "🦄",
    ":giraffe:": "🦒",
    ":elephant:": "🐘",
    ":rhinoceros:": "🦏",
    ":hippopotamus:": "🐋",
    ":dog2:": "🐕‍🦺",
    ":cow2:": "🐂",
    ":apple:": "🍎",
    ":cherry:": "🍒",
    ":papaya:": "🍑",
    ":chili_pepper:": "🌶️",
    ":peanuts:": "🥜",
    ":cashew:": "🌰",
    ":zucchini:": "🥒",
    ":bell_pepper:": "🫑",
    ":pine_nut:": "🌰",
    ":pomegranate:": "🍎",
    ":fig:": "🍇",
    ":whiskey:": "🥃",
    ":milk_glass:": "🥛",
    ":hot_chocolate:": "🍫",
    ":smoothie:": "🍹",
    ":milkshake:": "🍦",
    ":car:": "🚗",
    ":bus:": "🚌",
    ":truck:": "🚚",
    ":airplane:": "✈️",
    ":helicopter:": "🚁",
    ":rocket:": "🚀",
    ":boat:": "🚤",
    ":ship:": "🚢",
    ":train:": "🚆",
    ":subway:": "🚇",
    ":tram:": "🚊",
    ":train2:": "🚋",
    ":bicycle:": "🚲",
    ":skateboard:": "🛹",
    ":roller_coaster:": "🎢",
    ":carriage:": "🚃",
    ":police_car:": "🚓",
    ":fire_engine:": "🚒",
    ":ambulance:": "🚑",
    ":taxi:": "🚖",
    ":minibus:": "🚐",
    ":rickshaw:": "🛺",
    ":trolleybus:": "🚎",
    ":scooter:": "🛴",
    ":sailing_ship:": "⛵",
    ":house:": "🏠",
    ":house_with_garden:": "🏡",
    ":school:": "🏫",
    ":office:": "🏢",
    ":hospital:": "🏥",
    ":bank:": "🏦",
    ":atm:": "🏧",
    ":church:": "⛪",
    ":mosque:": "🕌",
    ":synagogue:": "🕍",
    ":wedding:": "💒",
    ":department_store:": "🏬",
    ":shopping_cart:": "🛒",
    ":factory:": "🏭",
    ":museum:": "🏛️",
    ":art_gallery:": "🖼️",
    ":stadium:": "🏟️",
    ":stadium_with_pitch:": "⚽",
    ":tent:": "⛺",
    ":cityscape:": "🏙️",
    ":desert:": "🏜️",
    ":mountain:": "🏔️",
    ":volcano:": "🌋",
    ":sunny:": "☀️",
    ":cloud:": "☁️",
    ":rainbow:": "🌈",
    ":snowflake:": "❄️",
    ":snowman:": "⛄",
    ":zap:": "⚡",
    ":cyclone:": "🌀",
    ":fog:": "🌫️",
    ":earth_africa:": "🌍",
    ":earth_americas:": "🌎",
    ":earth_asia:": "🌏",
    ":mountain_snow:": "🏔️",
    ":sunrise:": "🌅",
    ":sunset:": "🌇",
    ":stars:": "🌟",
    ":milky_way:": "🌌",
    ":comet:": "☄️",
    ":moon:": "🌙",
    ":new_moon:": "🌑",
    ":waxing_crescent_moon:": "🌒",
    ":first_quarter_moon:": "🌓",
    ":waxing_gibbous_moon:": "🌔",
    ":us:": "🇺🇸",
    ":canada:": "🇨🇦",
    ":uk:": "🇬🇧",
    ":germany:": "🇩🇪",
    ":france:": "🇫🇷",
    ":spain:": "🇪🇸",
    ":italy:": "🇮🇹",
    ":australia:": "🇦🇺",
    ":mexico:": "🇲🇽",
    ":brazil:": "🇧🇷",
    ":india:": "🇮🇳",
    ":china:": "🇨🇳",
    ":japan:": "🇯🇵",
    ":south_korea:": "🇰🇷",
    ":south_africa:": "🇿🇦",
    ":argentina:": "🇦🇷",
    ":russia:": "🇷🇺",
    ":sweden:": "🇸🇪",
    ":norway:": "🇳🇴",
    ":denmark:": "🇩🇰",
    ":finland:": "🇫🇮",
    ":netherlands:": "🇳🇱",
    ":belgium:": "🇧🇪",
    ":guitar:": "🎸",
    ":piano:": "🎹",
    ":violin:": "🎻",
    ":drum:": "🥁",
    ":microphone:": "🎤",
    ":musical_note:": "🎵",
    ":headphones:": "🎧",
    ":trophy:": "🏆",
    ":medal:": "🏅",
    ":chess_pawn:": "♟️",
    ":checkered_flag:": "🏁",
    ":sports_medal:": "🥇",
    ":film_projector:": "📽️",
    ":movie_camera:": "🎥",
    ":clapper:": "🎬",
    ":ticket:": "🎫",
    ":camera:": "📷",
    ":flashlight:": "🔦",
    ":hourglass:": "⏳",
    ":game_die:": "🎲",
    ":domino:": "🁸",
    ":magnet:": "🧲",
    ":scissors:": "✂️",
    ":globe_with_meridians:": "🌐",
    ":electric_plug:": "🔌",
    ":light_bulb:": "💡",
    ":gear:": "⚙️",
    ":wrench:": "🔧",
    ":hammer:": "🔨",
    ":lock:": "🔒",
    ":key:": "🔑",
  };
  youtubeSearchResults: YoutubeVideo[] = [];
  youtubeSearchKeyword: string = "";
  componentsReferences = Array<ComponentRef<any>>();
  previousComponent: {
    componentType: AppComponentName;
    inputs?: { [key: string]: any };
    previousComponentParameters?: { [key: string]: any };
  }[] = [];
  private youtubeSearchClearTimer?: any;
  private lastLastSeenUpdate: number | null = null;
  private _serverUpCache: number | null = null;
  private _serverUpCacheTime: number = 0;
  private _isResizingLeftPanel = false;
  private _resizeStartX = 0;
  private _resizeStartWidth = 0;
  navSearchTerm: string = "";
  navigationItems: MenuItem[] = [
    { ownership: 0, icon: "🌍", title: "Social", content: undefined },
    { ownership: 0, icon: "🤣", title: "Meme", content: undefined },
    { ownership: 0, icon: "🎖️", title: "Bug-Wars", content: undefined },
    { ownership: 0, icon: "🤖", title: "Meta-Bots", content: undefined },
    { ownership: 0, icon: "🗨️", title: "Chat", content: undefined },
    { ownership: 0, icon: "🎮", title: "Emulator", content: undefined },
    { ownership: 0, icon: "⚔️", title: "Array", content: undefined },
    { ownership: 0, icon: "🧠", title: "Wordler", content: undefined },
    { ownership: 0, icon: "🎯", title: "Mastermind", content: undefined },
    { ownership: 0, icon: "🌀", title: "Marbles", content: undefined },
    { ownership: 0, icon: "🖼️", title: "Art", content: undefined },
    { ownership: 0, icon: "📁", title: "Files", content: undefined },
    { ownership: 0, icon: "📅", title: "Calendar", content: undefined },
    { ownership: 0, icon: "☀️", title: "Weather", content: "" },
    { ownership: 0, icon: "✔️", title: "Todo", content: undefined },
    { ownership: 0, icon: "🎵", title: "Music", content: undefined },
    { ownership: 0, icon: "🎬", title: "Movie", content: undefined },
    { ownership: 0, icon: "🗒️", title: "Notepad", content: undefined },
    { ownership: 0, icon: "📔", title: "Diary", content: undefined },
    { ownership: 0, icon: "📇", title: "Contacts", content: undefined },
    { ownership: 0, icon: "📰", title: "News", content: undefined },
    { ownership: 0, icon: "₿", title: "Crypto-Hub", content: undefined },
    { ownership: 0, icon: "🔍", title: "Favourites", content: undefined },
    { ownership: 0, icon: "👽", title: "Ender", content: undefined },
    { ownership: 0, icon: "💀", title: "Bones", content: undefined },
    { ownership: 0, icon: "⛏️", title: "DigCraft", content: undefined },
    { ownership: 0, icon: "💯", title: "Top100", content: undefined },
    { ownership: 0, icon: "🎨", title: "Theme", content: undefined },
    { ownership: 0, icon: "🧐", title: "HostAi", content: undefined },
    { ownership: 0, icon: "🕸️", title: "Crawler", content: undefined },
    { ownership: 0, icon: "🔔", title: "Notifications", content: undefined },
    { ownership: 0, icon: "👤", title: "User", content: undefined },
    { ownership: 0, icon: "🖍️", title: "Paint", content: undefined },
    { ownership: 0, icon: "🏎️", title: "Racing", content: undefined },
    { ownership: 0, icon: "⛧", title: "D2Survivors", content: undefined },
    { ownership: 0, icon: "🧬", title: "Space: Evolves", content: undefined },
    { ownership: 0, icon: "👁️", title: "Moderator", content: undefined },
    { ownership: 0, icon: "📡", title: "SigInt", content: undefined },
    {
      ownership: 0,
      icon: "➕",
      title: "UpdateUserSettings",
      content: undefined,
    },
    { ownership: 0, icon: "📜", title: "User-Events", content: undefined },
    { ownership: 0, icon: "🌱", title: "Planter", content: undefined },
    { ownership: 0, icon: "🕷️", title: "Weaver", content: undefined },
    { ownership: 0, icon: "🃏", title: "MTG-Arena", content: undefined },
    { ownership: 0, icon: "🚔", title: "GrandTheft", content: undefined },
    { ownership: 0, icon: "🍳", title: "Recipe", content: undefined },
    { ownership: 0, icon: "📚", title: "eBooks", content: undefined },
    { ownership: 0, icon: "🔄", title: "Conversion", content: undefined },
    { ownership: 0, icon: "ℹ️", title: "Help", content: undefined },
  ];
  componentTitles: { [key: string]: string } = {
    Notification: "Notifications",
    "Crypto-Hub": "Crypto Hub",
    UpdateUserSettings: "Application Selection",
    "User-Events": "User Events",
    "Bug-Wars": "Bug Wars",
    Marbles: "Lose Your Marbles",
    Racing: "Grand Prix",
    D2Survivors: "Diablo 2",
    "Space: Evolves": "Space: Evolves",
  };
  leftMenuComponentTitles: { [key: string]: string } = {
    ...this.componentTitles,
    UpdateUserSettings: "Settings",
  };
  navigationItemDescriptions: MenuItem[] = [
    {
      ownership: 0,
      title: "Bug-Wars",
      content: `"Bug Wars" is a real-time strategy, massively multiplayer online game set in the near future. Create
  your base and compete against others for control over the map!`,
    },
    {
      ownership: 0,
      title: "Files",
      content: `A file system which is the backbone of the site.
  Anything publicly available in the filesystem can be used as an attachment anywhere on the site or
  shared publicly off-site for free!`,
    },
    {
      ownership: 0,
      title: "News",
      content: `Get the latest news on any subject from multiple different sources (from both main and non-mainstream
      news).`,
    },
    {
      ownership: 0,
      title: "Notifications",
      content: `Notifications from every app on the site, including comments, reactions, follows, trades, games and login alerts.
  Filter them by type or search them.`,
    },
    {
      ownership: 0,
      title: "Weather",
      content: `Get up to date weather information based on a location you supply or the automatically found location
      based on your IP-Address!`,
    },
    {
      ownership: 0,
      title: "Todo",
      content: `A todo list to keep track of everything you need to do. Create your own lists and save reminders to
  them!`,
    },
    {
      ownership: 0,
      title: "Music",
      content: `A music list to keep track of your favourite youtube songs! Once added, the songs are displayed and a
  playlist can be selected from your profile page!`,
    },
    {
      ownership: 0,
      title: "Movie",
      content: `A public movie & TV playlist board! Add YouTube shows/movies or video files, and every playlist
  created by anyone is publicly visible and playable by everyone — no sharing toggles needed.`,
    },
    {
      ownership: 0,
      title: "Crypto-Hub",
      content: `Crypto Hub does many Crypto-related things.
  <ul>
    <li>Keeps track of crypto prices for the most popular coins.</li>
    <li>Show your cryptocurrency wallet balance.</li>
    <li>Manage your cryptocurrency mining rigs.</li>
    <li>Manage your trade bot.</li>
    <li>View trading logs.</li>
  </ul>
  <div class="smallFont">
    Currently only supports the NiceHash API for mining rigs.
    If you do not have any mining rigs set up, you can quickly get started using Nicehash.
    Follow this <a href='http://nicehash.com' target="_blank">Link</a> for more info!
    <p>
    Crypto Hub Tradebot uses the Kraken API. More instructions on how to use the bot can be found in the Crypto Hub itself.
  </div>`,
    },
    {
      ownership: 0,
      title: "HostAi",
      content: `BugHosted's AI assistant. Chat with it, send images or videos, and get instant answers and help with anything.`,
    },
    {
      ownership: 0,
      title: "Notepad",
      content: `Jot down notes and share them with others. Saved news articles show up here.`,
    },
    {
      ownership: 0,
      title: "Diary",
      content: `Keep short personal diary entries with attachments. Dictate entries with your voice, hear them read aloud, and ask the AI questions about all entries or only the ones you select.`,
    },
    {
      ownership: 0,
      title: "Contacts",
      content: `Add your friends as contacts! Simply go to a person's profile page and click Add as Contact to keep
  track of friends' contact information and profiles.`,
    },
    {
      ownership: 0,
      title: "Crawler",
      content: `Our search engine with a full database of uncensored results. Index your website or search our
  database of websites for any information that can be found on the web.`,
    },
    {
      ownership: 0,
      title: "Calendar",
      content: `The Calendar helps you remember important things. Don't forget.`,
    },
    {
      ownership: 0,
      title: "Help",
      content: `Information on what every app can do displayed on screen.`,
    },
    {
      ownership: 0,
      title: "Meta-Bots",
      content: `A 2D pixel-art action RPG. Explore a story world with your MetaBot companions, fight enemies in real time,
  loot and upgrade gear, and climb the highscores.`,
    },
    {
      ownership: 0,
      title: "Social",
      content: `The site's social feed. Share posts and updates, follow people, join topic feeds, and comment or react
  to what others share.`,
    },
    {
      ownership: 0,
      title: "Meme",
      content: `Share memes, use them in chat, on the socials or even as a display picture!`,
    },
    {
      ownership: 0,
      title: "Wordler",
      content: `Can you defeat the Wordler? A word guessing game inspired from the NY Times website!`,
    },
    {
      ownership: 0,
      title: "Art",
      content: `Submit your art to the site, browse the gallery, and have others rate and comment on your work!`,
    },
    {
      ownership: 0,
      title: "D2Survivors",
      content: `A Diablo 2-inspired action RPG. Pick a class, fight through a full campaign across Acts 1-5,
  level up skills, loot gear and play solo or in co-op.`,
    },
    {
      ownership: 0,
      title: "Racing",
      content: `Multiplayer Grand Prix racing game! Race your friends and upgrade your ride!`,
    },
    {
      ownership: 0,
      title: "Space: Evolves",
      content: `A vertical roguelike space shooter. Evolve lasers, rockets, or shields while the bug swarm adapts.`,
    },
    {
      ownership: 0,
      title: "SigInt",
      content: `Signals Intelligence Across the globe. View intercepted signals from around the world.`,
    },
    {
      ownership: 0,
      title: "Mastermind",
      content: `The classic Mastermind game! A color sequence guessing game inspired from the original board game.`,
    },
    {
      ownership: 0,
      title: "Chat",
      content: `Chat system to connect you with your friends or groups of friends.`,
    },
    {
      ownership: 0,
      title: "Favourites",
      content: `Share and keep track of your favourite links.
  Make a list of your favourites, other users can see and search for the links you added too! Track how
  many people also added the favourite you created and see how popular your favourites are!`,
    },
    {
      ownership: 0,
      title: "Top100",
      content: `Create lists in topics and rank them according to a user voting system! 
  Use this to promote your favorite site, products, or just create a ranking list on any topic!`,
    },
    {
      ownership: 0,
      title: "Ender",
      content: `Ender is a fast multiplayer arena where neon lightcycles race and duel.
Players outmaneuver each other, lay down bike-walls to trap foes, and compete for survival and high scores.
Retro pixel visuals, short rounds, and emergent tactics make every match intense and replayable.`,
    },
    {
      ownership: 0,
      title: "Bones",
      content: `A 2D pixel-art action MMORPG. Create a hero, travel through dangerous regions, fight monsters in real time,
  party with other players, collect masks and gear, and climb the highscores.`,
    },
    {
      ownership: 0,
      title: "DigCraft",
      content: `A 3D multiplayer block-building game. Mine, craft, and build!`,
    },
    {
      ownership: 0,
      title: "GrandTheft",
      content: `A 3D multiplayer open-world crime game! Explore the city, fight and cause mayhem, customize your look,
  hit stunt jumps, and climb the leaderboards with friends.`,
    },
    {
      ownership: 0,
      title: "User-Events",
      content: `Display of all recent user events.`,
    },
    {
      ownership: 0,
      title: "Paint",
      content: `A built-in image editor. Draw, paint and edit pictures in your browser, then save them to your files.`,
    },
    {
      ownership: 0,
      title: "Planter",
      content: `Create a list of your plants, have AI keep watch over health and growth.`,
    },
    {
      ownership: 0,
      title: "Moderator",
      content: `Moderation tools for site moderators and chat moderators: review reports, manage chat bans and appeals,
  assign roles, handle site bans and IP blackholes, and read moderation logs.`,
    },
    {
      ownership: 0,
      title: "Marbles",
      content: `Your favourite marble game from windows 98, now playable with single and online multiplayer modes!`,
    },
    {
      ownership: 0,
      title: "Array",
      content: `The Array transports users down a seemingly infinite array.
  The further you go down the array, the more experience you gain.
  Find items to make you stronger!
  Fight other players for glory!`,
    },
    {
      ownership: 0,
      title: "Theme",
      content: `Change the site's theme! Share your theme with others or use a theme someone else has shared!`,
    },
    {
      ownership: 0,
      title: "Recipe",
      content: `Create, manage and share your food recipes with ingredients, instructions and photos.`,
    },
    {
      ownership: 0,
      title: "eBooks",
      content: `Your personal eBook library. Upload books in PDF, TXT or Word formats,
  give them covers and metadata, keep a private library, and share books with
  specific users or publicly in the community catalog.`,
    },
    {
      ownership: 0,
      title: "Conversion",
      content: `Convert images, audio and video between formats, build TrueType fonts from pixel-art letters, get AI vision
  reports, download YouTube audio or video, and turn text into ASCII art.`,
    },
    {
      ownership: 0,
      title: "Emulator",
      content: `Our emulator emulates multiple game consoles directly in your browser! Featuring:
      <ul>
        <li>Keeps track of your saved progress right on the server! Pick up and play from anywhere or any device as long as you are logged in.</li>
        <li>Supports mobile and desktop devices (any OS).</li>
        <li>Supports multiple gamepads and controllers, keyboard or direct-touch mode (for mobile devices).</li>
      </ul>
      <small>
        Currently supported systems: 3DO, Arcade, Atari 2600, Atari 5200, Atari 7800, Atari Jaguar, Atari Lynx,
        ColecoVision, Commodore 64, Commodore 128, Commodore Amiga, Commodore PET, Commodore Plus4, Commodore VIC-20, MAME 2003,
        NES-Famicom, Nintendo 64, Nintendo DS, Nintendo Game Boy Advance, Nintendo Game Boy, PlayStation, PSP, Sega 32X, Sega CD,
        Sega Game Gear, Sega Master System, Sega Mega Drive, Sega Saturn, SNES-Super Famicom, Virtual Boy
      </small>`,
    },
    {
      ownership: 0,
      title: "MTG-Arena",
      content: `A peaceful shared voxel world built on the DigCraft engine. Explore, gather, craft, build and level up
  with other players - combat is off.`,
    },
    {
      ownership: 0,
      title: "User",
      content: `View user profiles, social stats, posts, comments, friends and account options.`,
    },
    {
      ownership: 0,
      title: "UpdateUserSettings",
      content: `Settings for your profile, navigation menu, theme, notifications, active sessions and account security.`,
    },
    {
      ownership: 0,
      title: "Weaver",
      content: `Remote dashboard for Weaver — view kanban data, send commands, and monitor your Weaver AI agent from anywhere.`,
    },
  ];

  lastRunTimestamps: { [key: string]: number } = {};
  notificationTimers: { [key: string]: { timeout?: any; interval?: any } } = {};
  notificationsPausedAt: any;
  notificationsActive = false; // master flag to gate polling
  location?: { ip: string; city: string; country: string } = undefined;
  sessionToken?: string = undefined;
  userIdCache = new Map<string, number>();
  pollChecked = false;
  pollQuestion = "";
  pollResults: any = null;
  private isPollLoading = false;
  isShowingUserTagPopup = false;
  isShowingSecurityPopup = false;
  sessionRemainingText = "";
  isShowingLoginPrompt = false;
  preventShowSecurityPopup = false;
  isUploadingFile = false;
  popupUserTagUser?: User;
  isShowingChatTagPopup = false;
  popupChatTag?: PublicChatInfo;
  chatTagPopupTheme?: GetChatThemeResponse;
  isSpeaking = false;
  isShowingPasswordResetResult = false;
  passwordResetResultMessage = "";
  loginLockData: {
    isLocked: boolean;
    lockedAt: string;
    reason: string;
    hasPendingAppeal: boolean;
  } | null = null;
  loginPinData: { message?: string; expiresInMinutes?: number } | null = null;
  passwordResetResultSuccess = false;
  private securityTimeout: any = null;
  private securityCountdown: any = null;
  private readonly SESSION_FULL_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  private readonly SESSION_PRESENCE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  private readonly SESSION_WARNING_LEAD_MS = 15 * 60 * 1000;
  private readonly SESSION_PING_INTERVAL_MS = 5 * 60 * 1000;
  /** Longest delay browsers accept in setTimeout; larger values overflow to 0. */
  private readonly MAX_TIMEOUT_MS = 2147483647;
  /** How long Not now hides the warning while the token is near expiry. */
  private readonly SECURITY_WARNING_SNOOZE_MS = 5 * 60 * 1000;
  private sessionExpiresAt = 0;
  private componentMap: Partial<Record<AppComponentName, Type<any>>> = {
    Navigation: NavigationComponent,
    Favourites: FavouritesComponent,
    Calendar: CalendarComponent,
    Weather: WeatherComponent,
    Files: FileComponent,
    Todo: TodoComponent,
    Music: MusicComponent,
    Movie: MovieComponent,
    Notepad: NotepadComponent,
    Diary: DiaryComponent,
    Contacts: ContactsComponent,
    Array: ArrayComponent,
    "Bug-Wars": NexusComponent,
    "Meta-Bots": MetaComponent,
    Wordler: WordlerComponent,
    Mastermind: MastermindComponent,
    Art: ArtComponent,
    SigInt: SigIntComponent,
    News: NewsComponent,
    User: UserComponent,
    Social: SocialComponent,
    HostAi: HostAiComponent,
    Theme: ThemesComponent,
    MediaViewer: MediaViewerComponent,
    Crawler: CrawlerComponent,
    Meme: MemeComponent,
    Top100: TopComponent,
    Ender: EnderComponent,
    Bones: BonesComponent,
    "MTG-Arena": MtgArenaComponent,
    "Space: Evolves": SpaceEvolvesComponent,
    SpaceEvolves: SpaceEvolvesComponent,
    Planter: PlanterComponent,
    Weaver: WeaverComponent,
    Recipe: RecipeComponent,
    eBooks: EbooksComponent,
    Notifications: NotificationsComponent,
    UpdateUserSettings: UpdateUserSettingsComponent,
    "User-Events": UserEventsComponent,
    Paint: PaintComponent,
    Moderator: ModeratorComponent,
    Conversion: ConversionComponent,
  };
  private componentLoaders: Partial<
    Record<
      AppComponentName,
      () => Promise<Type<any> | { type: Type<any>; module: Type<any> }>
    >
  > = {
    Marbles: () =>
      import("./marbles/marbles.component").then((m) => m.MarblesComponent),
    Emulator: () =>
      import("./emulator/emulator.component").then((m) => m.EmulatorComponent),
    Chat: () => import("./chat/chat.component").then((m) => m.ChatComponent),
    DigCraft: () =>
      import("./digcraft/digcraft.component").then((m) => m.DigCraftComponent),
    GrandTheft: () =>
      import("./grandtheft/grandtheft.component").then(
        (m) => m.GrandTheftComponent,
      ),
    Racing: () =>
      import("./racing/racing.component").then((m) => m.RacingComponent),
    D2Survivors: () =>
      import("./d2survivors/d2survivors.component").then(
        (m) => m.D2SurvivorsComponent,
      ),
    "Space: Evolves": () =>
      import("./space-evolves/space-evolves.component").then(
        (m) => m.SpaceEvolvesComponent,
      ),
    "MTG-Arena": () =>
      import("./mtg-arena/mtg-arena.component").then(
        (m) => m.MtgArenaComponent,
      ),
    "Crypto-Hub": () =>
      import("./crypto-hub/crypto-hub.module").then((m) => ({
        type: m.CryptoHubComponent,
        module: m.CryptoModule,
      })),
  };
  private _createSeq = 0;
  private _pendingNav: {
    componentType: AppComponentName;
    inputs?: { [key: string]: any };
    previousComponentParameters?: { [key: string]: any };
    skipHistoryPush: boolean;
    popFirst?: boolean;
  } | null = null;
  userSelectedNavigationItems: Array<MenuItem> = [];
  constructor(
    private router: Router,
    private userService: UserService,
    private crawlerService: CrawlerService,
    private favouriteService: FavouriteService,
    private fileService: FileService,
    private pollService: PollService,
    private userEventService: UserEventService,
    private meta: Meta,
    private title: Title,
    private changeDetectorRef: ChangeDetectorRef,
    private sanitizer: DomSanitizer,
    private angLocation: Location,
    private chatService: ChatService,
  ) {}

  async ngOnInit() {
    if (this.getCookie("user")) {
      this.user = JSON.parse(this.getCookie("user"));
    }
    await this.restoreSessionFromVault();

    await this.getSelectedMenuItems().then(() => {
      this.navigationComponent?.refreshCounts();
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/firebase-messaging-sw.js")
        .catch((error) => {
          console.error("Service Worker registration failed:", error);
        });
    }
    this.updateLastSeenPeriodically();
    this.startSessionHeartbeat();
    if (this.user?.id) {
      // Refresh and validate the stored session when the app opens.
      this.updateLastSeen();
    }
    try {
      const saved = window.localStorage.getItem("leftPanelWidth");
      if (saved) {
        this.leftPanelWidth = parseInt(saved, 10);
      } else {
        this.leftPanelWidth = Math.max(this.minLeftPanelWidth, 260);
      }
      this.maxLeftPanelWidth = Math.max(
        this.leftPanelWidth,
        Math.floor((window.innerWidth || 1200) * 0.8),
      );
    } catch {
      this.leftPanelWidth = Math.max(this.minLeftPanelWidth, 350);
    }
  }

  ngAfterViewInit() {
    this.router.events.subscribe((event: any) => {
      if (event instanceof NavigationEnd) {
        console.log("NavigationEnd:", this.router.url);
        if (this.router.url.includes("Memes")) {
          this.checkAndClearRouterOutlet();
          const memeId = this.router.url
            .toLowerCase()
            .split("memes/")[1]
            ?.split("?")[0];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Meme", { memeId: memeId });
        } else if (this.router.url.includes("Social")) {
          this.checkAndClearRouterOutlet();
          const storyId = this.router.url
            .toLowerCase()
            .split("social/")[1]
            ?.split("?")[0];
          const query = new URLSearchParams(
            this.router.url.split("?")[1] ?? "",
          );
          const topic = query.get("topic") ?? undefined;
          const boardChatId = this.parseInteger(query.get("chatId"));
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Social", {
            storyId: storyId,
            topic: topic,
            chatId: boardChatId > 0 ? boardChatId : undefined,
          });
        } else if (this.router.url.includes("ResetPassword")) {
          this.checkAndClearRouterOutlet();
          const parts = this.router.url
            .split("ResetPassword/")[1]
            ?.split("?")[0];
          const token = parts?.split("/")[0];
          const username = parts?.split("/")[1]
            ? decodeURIComponent(parts.split("/")[1])
            : undefined;
          this.angLocation.replaceState(this.router.url.split("/")[0]);
          this.handlePasswordResetFromEmail(token, username);
        } else if (this.router.url.includes("User")) {
          this.checkAndClearRouterOutlet();
          const userId = this.router.url
            .toLowerCase()
            .split("user/")[1]
            ?.split("?")[0]
            .split("/")[0];
          const storyId = this.router.url
            .toLowerCase()
            .split("user/")[1]
            ?.split("/")[1];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("User", { userId: userId, storyId: storyId });
        } else if (this.router.url.includes("Chat")) {
          this.checkAndClearRouterOutlet();
          const chatUrlId = this.router.url
            .toLowerCase()
            .split("chat/")[1]
            ?.split("?")[0];
          const chatId = this.parseInteger(chatUrlId);
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Chat", {
            chatId: chatId > 0 ? chatId : undefined,
          });
        } else if (this.router.url.toLowerCase().includes("music")) {
          this.checkAndClearRouterOutlet();
          const shareToken = this.router.url
            .toLowerCase()
            .split("music/")[1]
            ?.split("?")[0];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Music", { shareToken: shareToken });
        } else if (this.router.url.toLowerCase().includes("movie")) {
          this.checkAndClearRouterOutlet();
          const playlistId = this.parseInteger(
            this.router.url.toLowerCase().split("movie/")[1]?.split("?")[0],
          );
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Movie", {
            playlistId: playlistId > 0 ? playlistId : undefined,
          });
        } else if (this.router.url.toLowerCase().includes("emulator")) {
          try {
            const url = new URL(window.location.href);
            const sp = url.searchParams;
            const rom = sp.get("romname") || sp.get("romName") || undefined;
            const id = sp.get("romId") || sp.get("romID") || undefined;
            const skip =
              sp.get("skipSaveFile") || sp.get("skipsavefile") || undefined;
            const core =
              sp.get("forcedCore") || sp.get("forcedcore") || undefined;
            const inputs: any = {};
            if (rom) inputs.presetRomName = rom;
            if (id && !isNaN(Number(id))) inputs.presetRomId = Number(id);
            if (typeof skip !== "undefined" && skip !== null)
              inputs.skipSaveFileRequested =
                String(skip).toLowerCase() === "true" || String(skip) === "1";
            if (core) inputs.presetForcedCore = core;
            inputs.inputtedParentRef = this;
            this.checkAndClearRouterOutlet();
            this.angLocation.replaceState(this.router.url.split("?")[0]);
            this.createComponent("Emulator", inputs);
          } catch (e) {
            console.log("Error parsing emulator URL parameters:", e);
            this.checkAndClearRouterOutlet();
            this.createComponent("Emulator");
          }
        } else if (
          this.router.url.includes("File") &&
          !this.router.url.includes("Emulator")
        ) {
          this.checkAndClearRouterOutlet();
          const fileId = this.router.url
            .toLowerCase()
            .split("file/")[1]
            ?.split("?")[0];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Files", { fileId: fileId });
        } else if (this.router.url.includes("Media")) {
          this.checkAndClearRouterOutlet();
          const fileId = this.router.url
            .toLowerCase()
            .split("media/")[1]
            ?.split("?")[0];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("MediaViewer", {
            fileId: fileId,
            isLoadedFromURL: true,
          });
        } else if (this.router.url.includes("Crawler")) {
          this.checkAndClearRouterOutlet();
          const url = this.router.url
            .toLowerCase()
            .split("crawler/")[1]
            ?.split("?")[0];
          if (url) {
            this.createComponent("Crawler", { url: url });
            this.angLocation.replaceState(this.router.url.split("?")[0]);
          } else {
            this.createComponent("Crawler");
          }
        } else if (this.router.url.includes("Array")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Array");
        } else if (this.router.url.toLowerCase().includes("emu")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Emulator");
        } else if (this.router.url.includes("War")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Bug-Wars");
        } else if (this.router.url.includes("Meta")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Meta-Bots");
        } else if (this.router.url.includes("Wordler")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Wordler");
        } else if (this.router.url.includes("Top")) {
          this.checkAndClearRouterOutlet();
          const entryId = this.parseInteger(
            this.router.url.toLowerCase().split("top/")[1]?.split("?")[0],
          );
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Top100", {
            entryId: entryId > 0 ? entryId : undefined,
          });
        } else if (this.router.url.toLowerCase().includes("ender")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Ender");
        } else if (this.router.url.toLowerCase().includes("bones")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Bones");
        } else if (this.router.url.toLowerCase().includes("digcraft")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("DigCraft");
        } else if (this.router.url.toLowerCase().includes("mastermind")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Mastermind");
        } else if (this.router.url.toLowerCase().includes("weaver")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Weaver");
        } else if (this.router.url.toLowerCase().includes("sigint")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("SigInt");
        } else if (
          this.router.url.toLowerCase().includes("space-evolves") ||
          this.router.url.toLowerCase().includes("spaceevolves")
        ) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Space: Evolves");
        } else if (this.router.url.toLowerCase().includes("racing")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Racing");
        } else if (
          this.router.url.toLowerCase().includes("mtgarena") ||
          this.router.url.toLowerCase().includes("mtg-arena")
        ) {
          this.checkAndClearRouterOutlet();
          this.createComponent("MTG-Arena");
        } else if (this.router.url.toLowerCase().includes("grandtheft")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("GrandTheft");
        } else if (this.router.url.toLowerCase().includes("d2survivors")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("D2Survivors");
        } else if (this.router.url.toLowerCase().includes("d2")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("D2Survivors");
        } else if (this.router.url.toLowerCase().includes("planter")) {
          this.checkAndClearRouterOutlet();
          const plantId = this.parseInteger(
            this.router.url.toLowerCase().split("planter/")[1]?.split("?")[0],
          );
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Planter", {
            plantId: plantId > 0 ? plantId : undefined,
          });
        } else if (
          this.router.url.toLowerCase().includes("ebooks") ||
          this.router.url.toLowerCase().includes("books")
        ) {
          this.checkAndClearRouterOutlet();
          const bookIdStr = this.router.url
            .toLowerCase()
            .split("books/")[1]
            ?.split("?")[0];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("eBooks", {
            preloadBookId: bookIdStr ? parseInt(bookIdStr, 10) : undefined,
          });
        } else if (this.router.url.toLowerCase().includes("marbles")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Marbles");
        } else if (this.router.url.toLowerCase().includes("paint")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Paint");
        } else if (this.router.url.toLowerCase().includes("user-events")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("User-Events");
        } else if (
          this.router.url.toLowerCase().includes("crypto") ||
          this.router.url.toLowerCase().includes("cryptocurrency") ||
          this.router.url.toLowerCase().includes("defi")
        ) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Crypto-Hub");
        } else if (
          this.router.url.includes("Host") ||
          this.router.url.includes("HostAi") ||
          this.router.url.includes("Ai")
        ) {
          this.checkAndClearRouterOutlet();
          this.createComponent("HostAi");
        } else if (this.router.url.toLowerCase().includes("recipe")) {
          this.checkAndClearRouterOutlet();
          const recipeIdStr = this.router.url
            .toLowerCase()
            .split("recipe/")[1]
            ?.split("?")[0];
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Recipe", {
            recipeId: recipeIdStr ? parseInt(recipeIdStr, 10) : undefined,
          });
        } else if (this.router.url.toLowerCase().includes("conversion")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Conversion");
        } else if (this.router.url.toLowerCase().includes("diary")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Diary");
        } else if (this.router.url.toLowerCase().includes("moderator")) {
          this.checkAndClearRouterOutlet();
          const tab =
            new URLSearchParams(this.router.url.split("?")[1] ?? "").get(
              "tab",
            ) ?? undefined;
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("Moderator", { initialTab: tab });
        } else if (this.router.url.toLowerCase().includes("notifications")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Notifications");
        } else if (this.router.url.toLowerCase().includes("calendar")) {
          this.checkAndClearRouterOutlet();
          this.createComponent("Calendar");
        } else if (this.router.url.toLowerCase().includes("news")) {
          this.checkAndClearRouterOutlet();
          const articleId = parseInt(
            this.router.url.toLowerCase().split("news/")[1]?.split("?")[0] ??
              "",
            10,
          );
          this.angLocation.replaceState(this.router.url.split("?")[0]);
          this.createComponent("News", {
            articleId:
              Number.isFinite(articleId) && articleId > 0
                ? articleId
                : undefined,
          });
        } else if (!this.user) {
          this.createComponent("User");
        }
      }
    });
  }
  async getSelectedMenuItems() {
    if (!this.user) {
      const guestTitles = [
        "Social",
        "Meme",
        "Chat",
        "Wordler",
        "Marbles",
        "Emulator",
        "Files",
        "Crypto-Hub",
        "Favourites",
        "Crawler",
        "HostAi",
        "Conversion",
        "eBooks",
        "User",
        "Help",
      ];
      this.userSelectedNavigationItems = this.navigationItems.filter((item) =>
        guestTitles.includes(item.title),
      );
    } else {
      this.userSelectedNavigationItems = await this.userService.getUserMenu(
        this.user.id,
      );
    }
    const helpComponentIndex = this.userSelectedNavigationItems.findIndex(
      (item) => item.title === "Help",
    );
    const userComponentIndex = this.userSelectedNavigationItems.findIndex(
      (item) => item.title === "User",
    );
    const userSettingsComponentIndex =
      this.userSelectedNavigationItems.findIndex(
        (item) => item.title === "UpdateUserSettings",
      );

    if (helpComponentIndex !== -1) {
      const helpComponent = this.userSelectedNavigationItems.splice(
        helpComponentIndex,
        1,
      )[0];
      this.userSelectedNavigationItems.push(helpComponent);
    }

    if (userComponentIndex !== -1) {
      const userComponent = this.userSelectedNavigationItems.splice(
        userComponentIndex,
        1,
      )[0];
      this.userSelectedNavigationItems.push(userComponent);
    }

    if (userSettingsComponentIndex !== -1) {
      const userSettingsComponent = this.userSelectedNavigationItems.splice(
        userSettingsComponentIndex,
        1,
      )[0];
      this.userSelectedNavigationItems.push(userSettingsComponent);
    }

    // Add Moderator panel for moderators
    if (this.user && (this.user.id === 1 || this.user.role === "moderator")) {
      if (
        !this.userSelectedNavigationItems.some(
          (item) => item.title === "Moderator",
        )
      ) {
        const modItem = this.navigationItems.find(
          (item) => item.title === "Moderator",
        );
        if (modItem) this.userSelectedNavigationItems.push(modItem);
      }
    }

    this.isNavigationInitialized = true;
  }
  checkAndClearRouterOutlet() {
    if (this.outlet) {
      this.router.navigate(["/"]);
      this.router.dispose();
    }
  }

  async createComponent(
    componentType: AppComponentName,
    inputs?: { [key: string]: any },
    previousComponentParameters?: { [key: string]: any },
    skipHistoryPush: boolean = false,
  ) {
    this.navigationComponent?.minimizeNav();
    this.closeOverlay();
    this.replacePageTitleAndDescription(componentType, componentType);

    if (!componentType || componentType.trim() === "") {
      this.navigationComponent?.maximizeNav();
      this.showNotification(
        "Invalid component type received. Returned to menu.",
      );
      return;
    }

    const seq = ++this._createSeq;
    const eagerClass = this.componentMap[componentType];
    const loader = this.componentLoaders[componentType];
    if (!eagerClass && !loader) {
      this.navigationComponent?.maximizeNav();
      this.showNotification(
        "Invalid component type received. Returned to menu.",
      );
      return;
    }

    let componentClass: Type<any> | undefined = eagerClass;
    let moduleRef: any = undefined;
    if (loader) {
      const loaded = await loader();
      // A newer navigation happened while this chunk was loading — bail out.
      if (seq !== this._createSeq) return;
      if (loaded && (loaded as any).module) {
        moduleRef = createNgModuleRef(
          (loaded as any).module,
          this.VCR.injector,
        );
        componentClass = (loaded as any).type;
      } else {
        componentClass = loaded as Type<any>;
      }
    }
    if (!componentClass) {
      this.navigationComponent?.maximizeNav();
      this.showNotification(
        "Invalid component type received. Returned to menu.",
      );
      return;
    }
    const existingComponent = this.componentsReferences.find(
      (compRef) => compRef.instance instanceof componentClass,
    );

    if (componentType !== "User" && existingComponent) {
      // Re-click on an already-open component: let it react (e.g. Social
      // clears its filters and re-searches) instead of silently ignoring it.
      const existingInstance: any = existingComponent.instance;
      if (typeof existingInstance?.onReopen === "function") {
        existingInstance.onReopen(inputs);
      }
      return;
    }

    // If the open component has unsaved text (e.g. a draft post), ask it to
    // confirm discarding before we tear everything down.
    const unsavedBlocker = this.findUnsavedBlocker();
    if (unsavedBlocker) {
      this._pendingNav = {
        componentType,
        inputs,
        previousComponentParameters,
        skipHistoryPush,
        popFirst: false,
      };
      unsavedBlocker.requestDiscardConfirm(() =>
        this.resumePendingNavigation(),
      );
      return;
    }

    this.removeAllComponents();
    if (!skipHistoryPush) {
      this.previousComponent.push({
        componentType: componentType,
        inputs: inputs,
        previousComponentParameters: previousComponentParameters,
      });
      if (this.previousComponent.length > 25) {
        this.previousComponent.shift();
      }
    }

    const childComponentRef = moduleRef
      ? this.VCR.createComponent(componentClass, {
          environmentInjector: moduleRef.injector,
        })
      : this.VCR.createComponent(componentClass);
    let childComponent: any = childComponentRef.instance;
    childComponent.unique_key = ++this.child_unique_key;
    childComponent.parentRef = this;

    if (inputs) {
      Object.keys(inputs).forEach((key) => {
        childComponent[key] = inputs[key];
      });
    }

    this.updateLastSeen();
    this.currentComponent = componentType;
    this.currentComponentParameters = previousComponentParameters ?? inputs;
    this.componentsReferences.push(childComponentRef);
    return childComponentRef;
  }

  goBack() {
    if (this.previousComponent.length <= 1) {
      return;
    }
    const target = this.previousComponent[this.previousComponent.length - 2];
    const unsavedBlocker = this.findUnsavedBlocker();
    if (unsavedBlocker && target) {
      this._pendingNav = {
        componentType: target.componentType,
        inputs: target.inputs,
        previousComponentParameters: target.previousComponentParameters,
        skipHistoryPush: true,
        popFirst: true,
      };
      unsavedBlocker.requestDiscardConfirm(() =>
        this.resumePendingNavigation(),
      );
      return;
    }
    this.previousComponent.pop();
    const t = this.previousComponent[this.previousComponent.length - 1];
    if (!t) return;
    this.createComponent(
      t.componentType,
      t.inputs,
      t.previousComponentParameters,
      true,
    );
  }

  private findUnsavedBlocker(): any {
    for (let i = this.componentsReferences.length - 1; i >= 0; i--) {
      const inst: any = this.componentsReferences[i]?.instance;
      if (
        inst &&
        typeof inst.hasUnsavedInput === "function" &&
        inst.hasUnsavedInput() &&
        typeof inst.requestDiscardConfirm === "function"
      ) {
        return inst;
      }
    }
    return null;
  }

  resumePendingNavigation() {
    const p = this._pendingNav;
    this._pendingNav = null;
    if (!p) return;
    if (p.popFirst && this.previousComponent.length > 1) {
      this.previousComponent.pop();
    }
    this.createComponent(
      p.componentType,
      p.inputs,
      p.previousComponentParameters,
      p.skipHistoryPush,
    );
  }
  removeComponent(key: number) {
    if (!this.VCR || this.VCR.length < 1) return;
    this.replacePageTitleAndDescription("Bug Hosted", "Bug Hosted");
    history.pushState({ page: "" }, "", "/");

    const componentRef = this.componentsReferences.find(
      (x) => x.instance.unique_key == key,
    );

    for (let x = 0; x < this.VCR.length; x++) {
      if (this.VCR.get(x) == componentRef?.hostView) {
        this.VCR.remove(x);
        componentRef?.destroy();
      }
    }

    this.componentsReferences = this.componentsReferences.filter(
      (x) => x.instance.unique_key !== key,
    );
    if (componentRef) {
      const removedType = Object.entries(this.componentMap).find(
        ([, cls]) => componentRef.instance instanceof cls,
      )?.[0];
      if (removedType) {
        const idx = this.previousComponent.findIndex(
          (x) => x.componentType === removedType,
        );
        if (idx !== -1) this.previousComponent.splice(idx, 1);
      }
    }
    this.currentComponentParameters = undefined;
    this.navigationComponent?.maximizeNav();
  }

  removeAllComponents() {
    if (!this.VCR || this.VCR.length < 1) return;

    this.componentsReferences.forEach((componentRef) => {
      componentRef.destroy();
    });

    this.VCR.clear();
    this.componentsReferences = [];
    this.isShowingUserTagPopup = false;
  }

  async resetUserCookie() {
    this.deleteCookie("user");
    this.setCookie("user", JSON.stringify(this.user), 30);
  }
  deleteCookie(name: string) {
    // Expire the cookie now, on both the shared domain and the host-only form,
    // so an old "user" cookie cannot restore a dead session after logout.
    const expires = "expires=Thu, 01 Jan 1970 00:00:00 GMT";
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${name}=; ${expires}; path=/; domain=.bughosted.com; SameSite=Lax${secure}`;
    document.cookie = `${name}=; ${expires}; path=/; SameSite=Lax${secure}`;
  }
  setCookie(
    name: string,
    value: string,
    expireDays: number,
    path: string = "",
  ) {
    const d: Date = new Date();
    d.setTime(d.getTime() + expireDays * 24 * 60 * 60 * 1000);
    const expires: string = `expires=${d.toUTCString()}`;
    const cpath: string = `; path=${path || "/"}`;
    const domain = "; domain=.bughosted.com";
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    const sameSite = "; SameSite=Lax";
    document.cookie = `${name}=${value}; ${expires}${cpath}${domain}${sameSite}${secure}`;
  }
  getCookie(name: string) {
    let ca: Array<string> = document.cookie.split(";");
    let caLen: number = ca.length;
    let cookieName = `${name}=`;
    let c: string;

    for (let i: number = 0; i < caLen; i += 1) {
      c = ca[i].replace(/^\s+/g, "");
      if (c.indexOf(cookieName) == 0) {
        return c.substring(cookieName.length, c.length);
      }
    }
    return "";
  }
  private _sessionVaultChecked = false;
  private async restoreSessionFromVault(): Promise<void> {
    if (this._sessionVaultChecked) return;
    this._sessionVaultChecked = true;
    if (!this.user?.id) return;
    const vaulted = await SessionVault.load(this.user.id);
    if (vaulted) {
      this.sessionToken = vaulted;
      this.sessionExpiresAt = Date.now() + this.SESSION_FULL_WINDOW_MS;
    }
  }
  async getSessionToken(): Promise<string> {
    if (!this.sessionToken && !this._sessionVaultChecked) {
      await this.restoreSessionFromVault();
    }
    return this.sessionToken ?? "";
  }
  get isSessionExpired(): boolean {
    return !!this.sessionExpiresAt && this.sessionExpiresAt <= Date.now();
  }

  openModal(isModal?: boolean, hasGamingFont?: boolean) {
    this.isModalOpen = true;
    setTimeout(() => {
      if (isModal) {
        this.isModal = true;
        this.modalComponent.isModal = true;
      } else if (!isModal || isModal === undefined) {
        this.isModal = false;
        this.modalComponent.isModal = false;
      }
      this.modalComponent.hasGamingFont = hasGamingFont ?? true;
    }, 100);
  }

  closeModal() {
    this.isModalOpen = false;
    this.modalComponent.isCloseButtonVisible = true;
  }
  setModalBody(msg: any) {
    if (!this.isModalOpen) {
      this.isModalOpen = true;
    }
    setTimeout(() => {
      this.modalComponent.setModalBody(msg);
    }, 100);
  }
  setModalHeader(msg: any) {
    if (!this.isModalOpen) {
      this.isModalOpen = true;
    }
    setTimeout(() => {
      this.modalComponent.setModalHeader(msg);
    }, 100);
  }
  hideBodyOverflow() {
    document.body.style.overflow = "hidden";
    const elems = document.getElementsByClassName("popupPanel");
    for (let x = 0; x < elems.length; x++) {
      (elems[x] as HTMLDivElement).style.overflow = "hidden";
    }
    const elems2 = document.getElementsByClassName("componentContainer");
    for (let x = 0; x < elems2.length; x++) {
      (elems2[x] as HTMLDivElement).style.overflow = "hidden";
    }
    const elems3 = document.getElementsByClassName("componentMain");
    for (let x = 0; x < elems3.length; x++) {
      (elems3[x] as HTMLDivElement).style.overflow = "hidden";
    }
    const elems4 = document.getElementsByTagName("html");
    for (let x = 0; x < elems4.length; x++) {
      (elems4[x] as HTMLElement).style.overflow = "hidden";
    }
  }
  restoreBodyOverflow() {
    document.body.style.overflow = "";
    const elems = document.getElementsByClassName("popupPanel");
    for (let x = 0; x < elems.length; x++) {
      (elems[x] as HTMLDivElement).style.overflow = "";
    }
    const elems2 = document.getElementsByClassName("componentMain");
    for (let x = 0; x < elems2.length; x++) {
      (elems2[x] as HTMLDivElement).style.overflow = "";
    }
    const elems3 = document.getElementsByClassName("componentContainer");
    for (let x = 0; x < elems3.length; x++) {
      (elems3[x] as HTMLDivElement).style.overflow = "";
    }
    const elems4 = document.getElementsByTagName("html");
    for (let x = 0; x < elems4.length; x++) {
      (elems4[x] as HTMLElement).style.overflow = "";
    }
  }
  showOverlay() {
    this.isShowingOverlay = true;
    this.hideBodyOverflow();
  }
  closeOverlay(clickButton = true) {
    if (clickButton) {
      const closeButtons =
        document.querySelectorAll<HTMLButtonElement>("#closeOverlay");

      closeButtons.forEach((button) => {
        const style = window.getComputedStyle(button);
        const isVisible =
          button.offsetParent !== null && // Not display: none or detached
          style.visibility !== "hidden" &&
          style.display !== "none" &&
          style.opacity !== "0";

        if (isVisible) {
          button.click();
        }
      });
    }
    this.isShowingOverlay = false;
    this.restoreBodyOverflow();
  }
  showUserTagPopup() {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(async () => {
      this.isShowingUserTagPopup = true;
    }, 500);
  }

  private _voterHoverUserId = 0;
  private _voterHoverTimer: any;

  showVoterUserTag(event: MouseEvent, userId: number) {
    if (!userId) return;
    this._voterHoverUserId = userId;
    clearTimeout(this._voterHoverTimer);

    const btn = document.getElementById("showUserTagButton");
    const inputX = document.getElementById("showUserTagX") as HTMLInputElement;
    const inputY = document.getElementById("showUserTagY") as HTMLInputElement;
    const inputId = document.getElementById(
      "showUserTagUserId",
    ) as HTMLInputElement;
    if (!btn || !inputX || !inputY || !inputId) return;

    inputId.value = userId.toString();
    let newX = event.clientX + 150;
    let newY = event.clientY + 30;
    const tagWidth = 200;
    const tagHeight = 80;
    const offset = 5;
    if (newX + tagWidth > window.innerWidth) newX = event.clientX - tagWidth;
    if (newY + tagHeight > window.innerHeight)
      newY = event.clientY - tagHeight - offset;
    if (newX < 0) newX = offset;
    if (newY < 0) newY = offset;
    inputX.value = newX.toString();
    inputY.value = newY.toString();
    btn.click();

    this._voterHoverTimer = setTimeout(() => {
      if (this._voterHoverUserId !== userId) {
        this.hideVoterUserTagNow();
      }
    }, 1000);
  }

  hideVoterUserTag() {
    this._voterHoverUserId = 0;
    setTimeout(() => {
      if (!this._voterHoverUserId) this.hideVoterUserTagNow();
    }, 500);
  }

  hideVoterUserTagNow() {
    clearTimeout(this._voterHoverTimer);
    const btn = document.getElementById("hideUserTagButton");
    if (btn) btn.click();
  }
  showChatTagPopup() {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(async () => {
      this.isShowingChatTagPopup = true;
      const chatId = (
        document.getElementById("showChatTagChatId") as HTMLInputElement
      )?.value;
      const id = this.parseInteger(chatId);
      if (id > 0)
        this.chatTagPopupTheme =
          (await this.chatService.getChatTheme(id)) ?? undefined;
    }, 500);
  }
  openUserSettings(
    previousComponent?: string,
    showOnlyAccountSection?: boolean,
    showOnlySelectableMenuItems?: boolean,
  ) {
    this.createComponent("UpdateUserSettings", {
      previousComponent: previousComponent,
      inputtedParentRef: this,
      showOnlySelectableMenuItems: showOnlySelectableMenuItems ?? false,
      areSelectableMenuItemsExplained: false,
      showOnlyAccountSection: showOnlyAccountSection ?? false,
    });
  }

  setViewportScalability(scalable?: boolean) {
    if (scalable === undefined) {
      scalable = true;
    }

    if (scalable) {
      window.location.reload();
    } else {
      this.meta.updateTag({
        name: "viewport",
        content: `width=device-width, initial-scale=1.0, user-scalable=no`,
      });
    }
  }

  async handlePasswordResetFromEmail(token: string, username?: string) {
    if (!token) {
      this.passwordResetResultMessage = "Invalid reset link.";
      this.passwordResetResultSuccess = false;
      this.isShowingPasswordResetResult = true;
      this.showOverlay();
      return;
    }
    let success = false;
    try {
      const response = await this.userService.resetPasswordWithToken(token);
      const result = await response.json();
      this.passwordResetResultMessage =
        result?.message ??
        (response.ok
          ? "Password reset successfully."
          : "Failed to reset password.");
      this.passwordResetResultSuccess = response.ok;
      success = response.ok;
    } catch {
      this.passwordResetResultMessage =
        "An error occurred while resetting your password.";
      this.passwordResetResultSuccess = false;
    }

    if (success && this.passwordResetResultSuccess && username) {
      try {
        await this.login(username, "", false, true);
        setTimeout(() => {
          this.openUserSettings("User", true);
          setTimeout(() => {
            this.showOverlay();
            this.isShowingPasswordResetResult = true;
          }, 500);
        }, 500);
      } catch (e) {
        console.log("Auto-login after password reset failed:", e);
      }
    } else {
      this.showOverlay();
      this.isShowingPasswordResetResult = true;
    }
  }

  async login(
    username: string,
    password: string,
    fromUserCreation?: boolean,
    fromPasswordReset?: boolean,
    pin?: string,
  ) {
    const loginData = (await this.userService.login(
      username,
      password,
      pin,
    )) as
      | { user: User; sessionToken: string }
      | {
          isLocked: boolean;
          lockedAt: string;
          reason: string;
          hasPendingAppeal: boolean;
        }
      | { requirePin: true; message?: string; expiresInMinutes?: number }
      | undefined;
    if (loginData && "isLocked" in loginData) {
      this.loginLockData = loginData as {
        isLocked: boolean;
        lockedAt: string;
        reason: string;
        hasPendingAppeal: boolean;
      };
      return undefined;
    }
    if (loginData && "requirePin" in loginData) {
      this.loginPinData = loginData as {
        message?: string;
        expiresInMinutes?: number;
      };
      return undefined;
    }
    const user = (loginData as { user: User; sessionToken: string } | undefined)
      ?.user;
    if (user && user.username) {
      user.pass = undefined;
      this.user = user;
      this.sessionToken = (
        loginData as { user: User; sessionToken: string }
      ).sessionToken;
      this.sessionExpiresAt = Date.now() + this.SESSION_FULL_WINDOW_MS;
      await SessionVault.save(this.sessionToken, user.id);
      // A fresh login means a future session expiry can redirect again.
      this._sessionExpiryRedirected = false;
      // Arm the inactivity warning timer and keep the session alive while the
      // app stays open.
      this.updateLastSeenPeriodically();
      this.startSessionHeartbeat();
      setTimeout(() => {
        this?.navigationComponent?.getThemeInfo();
      }, 50);
      this.resetUserCookie();
      this.showNotification(
        `${fromUserCreation ? "Welcome to BugHosted " + this.user?.username : this.getTimedGreetingMessage(this.user?.username || "")}.${fromPasswordReset ? " Please set a new password." : ""}`,
      );
      this.getLocation();
      this.userSelectedNavigationItems = await this.userService.getUserMenu(
        user.id,
      );
    }
    return this.user;
  }

  closePasswordResetResultPopup() {
    this.isShowingPasswordResetResult = false;
    this.passwordResetResultMessage = "";
    this.passwordResetResultSuccess = false;
    this.closeOverlay();
  }

  showNotification(text?: string) {
    if (!text) {
      return;
    } else {
      this.notifications.push(text);
      setTimeout(() => {
        this.notifications.shift();
      }, 8000);
    }
  }
  getTimedGreetingMessage(username: string): string {
    const hour = new Date().getHours();
    const messages =
      TIMED_GREETING_MESSAGES[hour] ?? TIMED_GREETING_MESSAGES[0];
    const template = messages[Math.floor(Math.random() * messages.length)];
    return template.replace("{name}", username || "friend");
  }
  cleanStoryText(text: string) {
    return text?.replace(/\[\/?[^]\]/g, "")?.replace(/https?:\/\/[^\s]+/g, "");
  }
  private _metaEls = new Map<string, HTMLMetaElement>();
  private _metaLast = new Map<string, string>();
  private setMeta(selector: string, content: string) {
    if (this._metaLast.get(selector) === content) return;
    let el = this._metaEls.get(selector);
    if (!el) {
      el = this.meta.getTag(selector) ?? undefined;
      if (!el) {
        const attr = selector.startsWith("name=")
          ? "name"
          : selector.startsWith("property=")
            ? "property"
            : "itemprop";
        const val = selector.replace(
          /^(name|property|itemprop)=\s*["']?|["']?\s*$/g,
          "",
        );
        const created = document.createElement("meta");
        created.setAttribute(attr, val);
        document.head.appendChild(created);
        el = created as HTMLMetaElement;
      }
      this._metaEls.set(selector, el);
    }
    el.setAttribute("content", content);
    this._metaLast.set(selector, content);
  }
  replacePageTitleAndDescription(
    title: string,
    description: string,
    image?: string,
  ) {
    let tmpTitle = title;
    let tmpDescription = description;
    const tmpImage = image ?? "https://bughosted.com/assets/logo.jpg";
    const tmpImageExtension = this.fileService.getFileExtension(tmpImage);
    const fileIsVideo =
      this.fileService.videoFileExtensions.includes(tmpImageExtension);

    // Clean the title and description text
    tmpTitle = this.cleanStoryText(tmpTitle);
    tmpDescription = this.cleanStoryText(tmpDescription);

    // Set the page title
    this.title.setTitle(tmpTitle);

    // Update the description meta tag
    this.setMeta('name="description"', tmpDescription ?? tmpTitle);

    // Open Graph (Facebook) Meta Tags
    this.setMeta('property="og:title"', tmpTitle);
    this.setMeta('property="og:description"', tmpDescription ?? tmpTitle);

    if (fileIsVideo) {
      // Video meta tags for Open Graph
      this.setMeta('property="og:type"', "video.other");
      this.setMeta('property="og:video"', tmpImage);
      this.setMeta('property="og:video:type"', `video/${tmpImageExtension}`);
    } else {
      // Image meta tags for Open Graph
      this.setMeta('property="og:image"', tmpImage);
      this.setMeta('property="og:image:secure_url"', tmpImage);
      this.setMeta('property="og:image:type"', `image/${tmpImageExtension}`);
    }

    // Twitter Meta Tags
    this.setMeta('name="twitter:title"', tmpTitle);
    this.setMeta('name="twitter:description"', tmpDescription ?? tmpTitle);
    this.setMeta('name="twitter:image"', tmpImage);
    this.setMeta('name="twitter:card"', "summary_large_image");

    // Google+ Meta Tags (deprecated, but some systems may still check)
    this.setMeta('itemprop="name"', tmpTitle);
    this.setMeta('itemprop="description"', tmpDescription ?? tmpTitle);
    this.setMeta('itemprop="image"', tmpImage);

    // LinkedIn Meta Tags
    this.setMeta('property="og:title"', tmpTitle);
    this.setMeta('property="og:description"', tmpDescription ?? tmpTitle);
    this.setMeta('property="og:image"', tmpImage);

    // Schema.org (for SEO purposes)
    this.setMeta('itemprop="name"', tmpTitle);
    this.setMeta('itemprop="description"', tmpDescription ?? tmpTitle);
    this.setMeta('itemprop="image"', tmpImage);

    return {
      title: tmpTitle,
      description: tmpDescription,
      image: tmpImage,
    };
  }

  getTextForDOM(text?: string, component_id?: any) {
    if (!text) return "";
    text = this.processPolls(text, component_id);
    // Decode custom [label][url] syntax into HTML anchors, then protect the
    // generated anchors while URL/YouTube processing runs. Without this mask,
    // the YouTube URL inside an anchor's href and click handler is processed a
    // second time, leaving the anchor attributes visible as post text.
    const inlineLinkPlaceholders: string[] = [];
    text = this.decodeInlineLinks(text).replace(
      /<a\b[^>]*>[\s\S]*?<\/a>/gi,
      (anchor) => {
        const index = inlineLinkPlaceholders.length;
        inlineLinkPlaceholders.push(anchor);
        return `__INLINE_LINK_${index}__`;
      },
    );

    const youtubeRegex =
      /(https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)([\w-]{11})|youtu\.be\/([\w-]{11}))(?:\S+)?)/g;

    // Step 0: In a post's or a comment's text, the places it names open the
    // globe centred on them. Chat, notes and recipes keep their plain text.
    // This runs while inline links are still masked, so a place inside a link is
    // left alone, and the URLs still in the text are masked for the same reason.
    if (/^(storyText|commentText)/.test(`${component_id ?? ""}`)) {
      text = this.linkPlaceNames(text);
    }

    // Step 1: Temporarily replace YouTube links with placeholders
    text = text.replace(youtubeRegex, (match, url, videoId, shortVideoId) => {
      const id = videoId || shortVideoId;
      return `__YOUTUBE__${id}__YOUTUBE__`;
    });

    // Step 2: Convert regular URLs into clickable links
    text = text
      .replace(
        /(<!--[\s\S]*?-->)|(<a[^>]*>.*?<\/a>)|(https?:\/\/[a-zA-Z0-9\-._~:/?#@!$&'()*+,;=%]+)/gi,
        (match, comment, existingLink, url) => {
          if (comment || existingLink) return match;
          return `<a href='${url}' target="_blank" rel="noopener noreferrer" class="cursorPointer generated-link">${url}</a>`;
        },
      )
      .replace(/\n/g, "<br>");

    // Step 3: Replace YouTube placeholders with clickable links, then restore
    // custom inline links exactly as generated by decodeInlineLinks().
    text = text.replace(
      /__YOUTUBE__([\w-]{11})__YOUTUBE__/g,
      (match, videoId) => {
        return `<a href="https://www.youtube.com/watch?v=${videoId}" target="_blank" rel="noopener noreferrer" class="cursorPointer youtube-link generated-link">https://www.youtube.com/watch?v=${videoId}</a>`;
      },
    );
    text = text.replace(
      /__INLINE_LINK_(\d+)__/g,
      (match, index) => inlineLinkPlaceholders[Number(index)] ?? match,
    );

    // Step 4: Convert quotes and style the quote text
    const processQuotes = (inputText: string): string => {
      let processedText = inputText;
      while (
        /\[Quoting \{(.+?)\|(\d+)\|([\d-T:.]+)\}: (.*?)\](?!\])/gs.test(
          processedText,
        )
      ) {
        processedText = processedText.replace(
          /\[Quoting \{(.+?)\|(\d+)\|([\d-T:.]+)\}: (.*?)\](?!\])/gs,
          (match, username, userId, timestamp, quotedMessage) => {
            const formattedTimestamp = this.convertUtcToLocalTime(timestamp);
            const maxLength = 200;
            const truncatedMessage =
              quotedMessage.length > maxLength &&
              !quotedMessage.includes("____QUOTE_START____") &&
              !quotedMessage.includes("____QUOTE_END____")
                ? quotedMessage.slice(0, maxLength) + "..."
                : quotedMessage;
            const escapedQuotedMessage = encodeURIComponent(truncatedMessage);
            return `
            ____QUOTE_START____<div class="quote-text quote-link" onClick="document.getElementById('scrollToQuoteDateInput').value='${timestamp}';document.getElementById('scrollToQuoteMessageInput').value='${escapedQuotedMessage}';document.getElementById('quoteClickButton').click()">
                <span class="quote-user">${username}</span>
                <span class="quote-time">(${formattedTimestamp})</span>:  
                "<span class="quote-message">${truncatedMessage}</span>"
            </div>____QUOTE_END____`;
          },
        );
      }
      processedText = processedText
        .replace(/____QUOTE_END____/g, "")
        .replace(/____QUOTE_START____/g, "");
      return processedText;
    };

    text = processQuotes(text);
    text = text
      .replace(
        /(<br[^>]*>[\s\r\n]*)*(#{2,4})\s+([^<\r\n]+)([\s\r\n]*<br[^>]*>)*/gi,
        (match, leadingBr, hashes, title, trailingBr) => {
          // Calculate header level (minimum h2, maximum h3)
          const hashCount = Math.min(hashes.length, 4); // Count # symbols
          const headerLevel = Math.min(hashCount, 3); // Limit to h3 maximum

          // Keep original <br> tags but replace header
          return (
            (leadingBr || "") +
            `<h${headerLevel}>${title.trim()}</h${headerLevel}>` +
            (trailingBr || "")
          );
        },
      )
      .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>")
      .replace(/\[b\](.*?)\[\/b\]/gi, "<b>$1</b>")
      .replace(/\[\*\](.*?)\[\/\*\]/gi, "<br>• $1")
      .replace(/\[i\](.*?)\[\/i\]/gi, "<i>$1</i>")
      .replace(/\[u\](.*?)\[\/u\]/gi, "<u>$1</u>");

    text = this.replaceEmojisInMessage(text);

    // Step 6: Replace ||component:<component-name>|| with a link. A component
    // with a router URL becomes a real anchor so the browser keeps link
    // behaviour (middle click, ctrl click, open in new tab). The rest are
    // anchors too and open through createComponent on click.
    // Component titles are not limited to identifier characters (for example,
    // "Space: Evolves"), so capture everything up to the closing token instead
    // of using [\\w-]+. The JSON value is escaped for the HTML attribute so a
    // title can never break the inline click handler.
    text = text.replace(
      /\|\|\s*component:([^|\r\n]+?)\s*\|\|/g,
      (match, rawComponentName) => {
        const componentName = String(rawComponentName).trim();
        const safeComponentValue = this.escapeHtmlAttributeValue(
          JSON.stringify(componentName),
        );
        const displayName = this.escapeHtml(
          this.componentTitles[componentName] ?? componentName,
        );
        const route = COMPONENT_ROUTES[componentName];
        const href = route ? this.escapeHtmlAttributeValue(route) : "#";
        const roleAttribute = route ? "" : ' role="link"';
        return `<a href="${href}" class="linkedComponent" data-component="${safeComponentValue}"${roleAttribute}>${displayName}${this.getIconByTitle(componentName) ?? ""}</a>`;
      },
    );

    // Step 7: Replace @username with a placeholder for UserTagComponent
    text = text.replace(/@(\w+)/g, (match, username) => {
      return `<span class="userMentionSpan" onClick="document.getElementById('userMentionInput').value='${username}';document.getElementById('userMentionButton').click()" class="user-mention">@${username}</span>`;
    });

    // Step 8: Replace [spoiler]...[/spoiler] with an inline clickable span that triggers
    // a hidden button (so the event is routed through Angular like user mentions)
    text = text.replace(/\[spoiler\](.*?)\[\/spoiler\]/gis, (match, inner) => {
      const safeInner = (inner ?? "")
        .replace(/'/g, "&#39;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      return `<span class="spoiler" role="button" title="${safeInner}"><span class="spoiler__content">${safeInner}</span></span>`;
    });

    return this.sanitizer.bypassSecurityTrustHtml(text);
  }

  private _pollVoteData = new Map<
    string,
    { interactiveHtml: string; signature: string; viewingResults?: boolean }
  >();
  private processPolls(text: string, component_id: any): string {
    const pollRegex = /\[Poll\](.*?)\[\/Poll\]/gs;
    const normalizeComponentId = (comp: any) => {
      if (!comp && comp !== 0) return "";
      const s = String(comp);
      const prefixes = ["commentText", "storyText", "messageText"];
      foreachPrefix: for (const p of prefixes) {
        const idx = s.lastIndexOf(p);
        if (idx >= 0) {
          return s.substring(idx);
        }
      }
      return s;
    };

    return text.replace(pollRegex, (match: string, content: string): string => {
      const normalizedComponentId = normalizeComponentId(component_id);
      // Generate a unique ID for this poll
      const pollId = `poll_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      // Parse poll content
      const lines: string[] = content
        .split("\n")
        .map((l: string) => l.trim())
        .filter((l: string) => l);

      if (lines.length < 2) {
        return '<div class="poll-error">Invalid poll format</div>';
      }

      const question: string = lines[0].replace("Question:", "").trim();
      const options: string[] = lines
        .slice(1)
        .filter((line: string) => line.startsWith("Option"))
        .map((line: string) => line.replace(/Option \d+:/, "").trim());

      if (options.length < 2) {
        return '<div class="poll-error">Poll needs at least 2 options</div>';
      }

      // Generate poll HTML
      let pollHtml: string = `<div class="poll-container"><div class="poll-question">${question}</div><div class="poll-options">`;
      let hasVoted = false;
      options.forEach((option: string, index: number) => {
        if (!option.includes("votes, ")) {
          const escOption = ("" + option).replace(/'/g, "");
          pollHtml += `
            <div class="poll-option">
              <div class="poll-option-interactive">
                <input type="checkbox" value="${option}" id="poll-option-${pollId}-${index}" name="poll-options-${pollId}" onClick="document.getElementById('pollCheckId').value='poll-option-${pollId}-${index}';document.getElementById('pollValue').value='${escOption}';document.getElementById('pollQuestion').value='${this.htmlEncodeForInput(question)}';document.getElementById('pollComponentId').value='${normalizedComponentId}';document.getElementById('pollCheckClickedButton').click()">
                <label for="poll-option-${pollId}-${index}" onClick="document.getElementById('pollCheckId').value='poll-option-${pollId}-${index}';document.getElementById('pollValue').value='${escOption}';document.getElementById('pollQuestion').value='${this.htmlEncodeForInput(question)}';document.getElementById('pollComponentId').value='${normalizedComponentId}';document.getElementById('pollCheckClickedButton').click()">${option}</label>
              </div>
            </div>
          `;
        } else {
          hasVoted = true;
          const optionText = option.trim();
          let percentage = 0;
          const pctMatch = optionText.match(/(\d+)\s*%/);
          if (pctMatch && pctMatch[1]) {
            percentage = parseInt(pctMatch[1], 10) || 0;
          }
          pollHtml += `
          <div class="poll-option">
            <div class="poll-option-text">
              ${optionText} ${percentage > 0 ? `<span class="poll-bar" style="width: ${percentage}%">(${percentage}%)</span>` : ""}
              </div>
                     </div>`;
        }
      });

      pollHtml += `</div>`;
      if (!hasVoted) {
        const safeQ = this.htmlEncodeForInput(question);
        pollHtml += `<div class="poll-controls"><button type="button" class="poll-view-results" onclick="document.getElementById('pollComponentId').value='${normalizedComponentId}';document.getElementById('pollQuestion').value='${safeQ}';document.getElementById('pollViewResultsButton').click()">View results</button></div>`;
        this._pollVoteData.set(normalizedComponentId, {
          interactiveHtml: pollHtml + "</div>",
          signature: "",
        });
      }
      pollHtml += `</div>`;

      return pollHtml.replace(/\n/g, "");
    });
  }
  private htmlEncodeForInput(str: string): string {
    return str.replaceAll("'", "");
  }
  private escapeHtmlAttributeValue(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/'/g, "&#39;");
  }
  getIconByTitle(title: string): string | undefined {
    if (title.toLowerCase() == "reactions") return "🙂";
    const item = this.navigationItems.find((x) => x.title === title);
    return item?.icon;
  }
  replaceEmojisInMessage(msg: string) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const escapedKeys = Object.keys(this.emojiMap).map((key) =>
      key.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&"),
    );
    const emojiRegex = new RegExp(escapedKeys.join("|"), "g");

    const componentRegex = /\|\|\s*component:([^|\r\n]+?)\s*\|\|/g;
    const placeholders: string[] = [];
    const placeholderPrefix = "__COMPONENT_PLACEHOLDER_";
    const masked = msg.replace(componentRegex, (m) => {
      const idx = placeholders.length;
      placeholders.push(m);
      return `${placeholderPrefix}${idx}__`;
    });

    const parts = masked.split(urlRegex);

    const processedParts = parts.map((part) => {
      if (urlRegex.test(part)) {
        return part;
      } else {
        return part.replace(emojiRegex, (match) => this.emojiMap[match]);
      }
    });

    let result = processedParts.join("");
    for (let i = 0; i < placeholders.length; i++) {
      result = result.split(`${placeholderPrefix}${i}__`).join(placeholders[i]);
    }
    return result;
  }

  scrollToQuote() {
    console.log("FIRED scrollToQuote");
    let timestamp = (
      document.getElementById("scrollToQuoteDateInput") as HTMLInputElement
    ).value;
    let message = (
      document.getElementById("scrollToQuoteMessageInput") as HTMLInputElement
    ).value;
    if (!timestamp || !message) {
      return;
    }
    message = decodeURIComponent(message);
    const messageElements = [
      ...Array.from(document.getElementsByTagName("div")),
      ...Array.from(document.getElementsByTagName("span")),
    ];
    let foundMatch = false;
    for (const element of messageElements) {
      const elementText = element.textContent?.trim() || "";
      const elementTimestamp = element.getAttribute("data-timestamp");

      if (
        (elementText.toLowerCase().includes(message.toLowerCase()) &&
          (element.classList.contains("messageContainer") ||
            element.classList.contains("commentContent"))) ||
        elementTimestamp === timestamp
      ) {
        foundMatch = true;
        console.log("scrolling to quote");
        element.scrollIntoView({ behavior: "smooth", block: "center" });
        break;
      }
    }
    if (!foundMatch) {
      console.log("No matching message found.");
    }
  }
  formatTimestamp(timestamp: any) {
    const date = new Date(timestamp);
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const day = date.getDate().toString().padStart(2, "0");
    const hours = date.getHours().toString().padStart(2, "0");
    const minutes = date.getMinutes().toString().padStart(2, "0");
    return `${month}/${day} ${hours}:${minutes}`;
  }
  convertUtcToLocalTime(date?: Date): string {
    if (!date) return "";

    const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    const utcDate = date.toString().includes("Z")
      ? new Date(date)
      : new Date(date + "Z");

    const options = {
      timeZone: userTimeZone,
      hour12: false,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    } as Intl.DateTimeFormatOptions;

    return utcDate.toLocaleString("en-US", options);
  }
  getDirectoryName(file: FileEntry): string {
    let base = file.directory
      ?.replace("E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/", "")
      .trim();
    if (base === "") {
      return ".";
    }
    return base ?? "";
  }
  playYoutubeVideo(videoId?: string, playlist?: string[]) {
    this.showOverlay();
    this.isShowingYoutubePopup = true;
    console.log("Playing YouTube video with ID:", videoId);
    videoId =
      videoId ??
      (document.getElementById("youtubeVideoIdInput") as HTMLInputElement)
        .value;
    const ids = (playlist ?? []).filter((id) => !!id);
    if (videoId && !ids.includes(videoId)) ids.unshift(videoId);
    this.youtubePopupVideoIds = ids;
    this.youtubePopupIndex = Math.max(0, videoId ? ids.indexOf(videoId) : 0);
    setTimeout(() => {
      this.loadYoutubePopupVideo();
    }, 50);
  }
  private loadYoutubePopupVideo() {
    const target = document.getElementById(
      `youtubeIframe`,
    ) as HTMLIFrameElement;
    const videoId = this.youtubePopupVideoIds[this.youtubePopupIndex];
    if (!target || !videoId) {
      console.error("YouTube iframe or video ID not found.");
      return;
    }
    target.src = `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1`;
  }
  canGoToPreviousYoutube() {
    return this.youtubePopupIndex > 0;
  }
  canGoToNextYoutube() {
    return this.youtubePopupIndex < this.youtubePopupVideoIds.length - 1;
  }
  previousYoutubeVideo() {
    if (!this.canGoToPreviousYoutube()) return;
    this.youtubePopupIndex -= 1;
    this.loadYoutubePopupVideo();
  }
  nextYoutubeVideo() {
    if (!this.canGoToNextYoutube()) return;
    this.youtubePopupIndex += 1;
    this.loadYoutubePopupVideo();
  }
  closeYoutubePopup() {
    this.closeOverlay();
    let target = document.getElementById(`youtubeIframe`) as HTMLIFrameElement;
    if (target) {
      target.src = "";
    }
    this.isShowingYoutubePopup = false;
    this.youtubePopupVideoIds = [];
    this.youtubePopupIndex = 0;
  }
  isYoutubeUrl(url?: string) {
    if (!url) return false;
    try {
      const parsedUrl = new URL(url);
      const isYoutubeDomain = [
        "www.youtube.com",
        "m.youtube.com",
        "youtube.com",
        "youtu.be",
      ].includes(parsedUrl.hostname);

      return isYoutubeDomain;
    } catch (e) {
      return false;
    }
  }
  getYouTubeVideoId(url?: string): string | null {
    if (!url) return null;
    return this.fileService.parseYoutubeId(url);
  }
  private linkPlaceNames(text: string): string {
    if (!text) return text;
    const urls: string[] = [];
    const masked = text.replace(/https?:\/\/\S+/gi, (url) => {
      urls.push(url);
      return `\u0000URL${urls.length - 1}\u0000`;
    });
    const linked = linkPlaceMentionsInText(masked);
    return linked.replace(
      /\u0000URL(\d+)\u0000/g,
      (_match, index: string) => urls[Number(index)] ?? "",
    );
  }

  private isYoutubeVideoUrl(url: string): boolean {
    if (!this.isYoutubeUrl(url)) return false;
    return !!this.getYouTubeVideoId(url);
  }
  isYoutubeShortUrl(url: string): boolean {
    if (!this.isYoutubeUrl(url)) {
      return false;
    }
    try {
      return new URL(url).pathname.includes("/shorts/");
    } catch {
      return false;
    }
  }
  /** Open links in generated text (comments, posts, chat). A normal Angular
   *  click handler works on touch screens and never relies on a synthetic
   *  click, so links stay clickable inside media viewers and file rows. */
  @HostListener("document:click", ["$event"])
  onGeneratedLinkClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const link = target?.closest?.("a.generated-link") as HTMLAnchorElement | null;
    if (!link) return;
    const url = (link.getAttribute("href") || link.textContent || "").trim();
    if (!/^https?:\/\//i.test(url)) return;
    event.preventDefault();
    event.stopPropagation();
    this.visitExternalLink(url);
  }

  @HostListener("document:click", ["$event"])
  onGeneratedComponentLinkClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLElement>(
      ".linkedComponent[data-component]",
    );
    if (!link) return;
    const encoded = link.dataset["component"];
    if (!encoded) return;
    let name = "";
    try {
      const title = JSON.parse(encoded);
      name = typeof title === "string" ? title.trim() : "";
    } catch {
      return; /* Ignore malformed generated content. */
    }
    if (!name || !isAppComponentName(name)) return;
    const anchor = link instanceof HTMLAnchorElement ? link : null;
    const href = anchor?.getAttribute("href") ?? "";
    const route = href && href !== "#" ? href : undefined;
    // A modified click on a real route link opens it in a new tab or window
    // through the browser itself, so leave the event alone.
    if (
      route &&
      (event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0)
    ) {
      return;
    }
    event.preventDefault();
    if (route) {
      const current = this.router.url.split("?")[0];
      if (current === route) void this.createComponent(name);
      else void this.router.navigateByUrl(route);
      return;
    }
    void this.createComponent(name);
  }

  @HostListener("document:click", ["$event"])
  onPlaceLinkClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLElement>(".globeLocationLink[data-lat]");
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    this.openGlobeAt(
      Number(link.dataset["lat"]),
      Number(link.dataset["lon"]),
      link.dataset["label"] || undefined,
    );
  }

  @HostListener("document:keydown.enter", ["$event"])
  onPlaceLinkEnter(event: Event): void {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLElement>(".globeLocationLink[data-lat]");
    if (!link) return;
    event.preventDefault();
    this.openGlobeAt(
      Number(link.dataset["lat"]),
      Number(link.dataset["lon"]),
      link.dataset["label"] || undefined,
    );
  }

  openGlobeAt(lat: number, lon: number, label?: string): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    void this.createComponent("SigInt", {
      focusLocation: { lat, lon, label },
    });
  }

  createComponentButtonClicked() {
    const title = (
      document.getElementById("componentCreateName") as HTMLInputElement
    ).value;
    if (title && isAppComponentName(title)) {
      this.createComponent(title);
    } else if (title) {
      this.navigationComponent?.maximizeNav();
      this.showNotification(
        "Invalid component type received. Returned to menu.",
      );
    }
  }
  visitExternalLinkButtonClicked() {
    const url = (
      document.getElementById("hiddenUrlToVisit") as HTMLInputElement
    ).value;
    (document.getElementById("hiddenUrlToVisit") as HTMLInputElement).value =
      "";
    this.indexLink(url);
  }
  visitExternalLink(url?: string, index = true, forceNewTab = false) {
    if (!url) return;
    if (index) {
      this.indexLink(url, true);
    }

    if (!forceNewTab && this.isYoutubeVideoUrl(url)) {
      const videoId = this.getYouTubeVideoId(url)!;
      this.userEventService.insertUserEvent(
        this.user?.id ?? 0,
        "youtube",
        `Watched ${url}`,
      );
      this.playYoutubeVideo(videoId);
    } else {
      this.userEventService.insertUserEvent(
        this.user?.id ?? 0,
        "link",
        `Visited ${url}`,
      );
      window.open(url, "_blank");
    }

    event?.stopPropagation();
  }
  async indexLink(url: string, skipUserEvent = false) {
    this.crawlerService.indexLink(url);
    if (!skipUserEvent) {
      this.userEventService.insertUserEvent(
        this.user?.id ?? 0,
        "link",
        `Visited ${url}`,
      );
    }
  }

  async addFavourite(url?: string, imgUrl?: string, name?: string) {
    if (!this.user) return alert("You must be logged in to add a favourite!");
    if (!url) return alert("Url must be supplied to add a favourite!");

    let finalName = "";

    try {
      // Extract domain from URL (remove http(s):// and anything after TLD)
      const domainMatch = url.match(/^(?:https?:\/\/)?([^\/]+)/);
      const domain = domainMatch ? domainMatch[1] : "";

      if (domain.length <= 45) {
        finalName = domain; // Use domain if it fits
      } else if (name) {
        // If domain is too long, fallback to the provided name
        const splitName = name.split(" ");
        if (splitName.length > 1 && splitName[0].length <= 45) {
          finalName = splitName[0]; // Use first word if it fits
        } else {
          finalName = name.substring(0, 45); // Hard truncate to 45 chars
        }
      } else {
        finalName = domain.substring(0, 45); // If name is null and domain is long, truncate it
      }
    } catch (error) {
      console.error("Error processing name:", error);
      finalName = name ? name.substring(0, 45) : url.substring(0, 45); // Fallback: hard truncate
    }

    this.favouriteService
      .updateFavourites(this.user, url, 0, imgUrl, finalName)
      .then((res) => {
        if (res) {
          this.showNotification(res.message || res);
        }
      });

    event?.stopPropagation();
  }
  private sessionPingTimer: any = null;
  private sessionPingListenersAttached = false;
  /**
   * Keeps an open app's session alive. Every authenticated request slides the
   * server expiry, but long-running views (games, emulator) may make none for
   * hours. A light presence ping every few minutes, plus one when the tab
   * becomes visible or the network returns, records last_seen so the session
   * never expires while the user is actually present.
   */
  private startSessionHeartbeat() {
    if (this.sessionPingTimer) {
      clearInterval(this.sessionPingTimer);
    }
    this.sessionPingTimer = setInterval(() => {
      if (!this.user?.id || this.isUploadingFile) return;
      this.updateLastSeen();
    }, this.SESSION_PING_INTERVAL_MS);
    if (!this.sessionPingListenersAttached && typeof document !== "undefined") {
      this.sessionPingListenersAttached = true;
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.user?.id) {
          this.updateLastSeen();
        }
      });
      window.addEventListener("online", () => {
        if (this.user?.id) this.updateLastSeen();
      });
    }
  }
  /**
   * Schedules the security warning to fire 15 minutes BEFORE the token expires.
   * Re-armed on every presence ping / refresh (which pushes sessionExpiresAt out
   * to a full 30-day window), so actively navigating users never see it; it only
   * appears once the user has been quiet long enough for the token to approach
   * expiry.
   */
  updateLastSeenPeriodically(minDelayMs = 0) {
    if (this.securityTimeout) {
      clearTimeout(this.securityTimeout);
      this.securityTimeout = null;
    }
    if (!this.user?.id || this.preventShowSecurityPopup) return;
    // The token mirror may be unknown right after a reload — assume a fresh
    // full window (the server re-slides the cookie token on the next ping).
    const now = Date.now();
    const expiresAt =
      this.sessionExpiresAt || now + this.SESSION_FULL_WINDOW_MS;
    const msUntilWarning = Math.max(
      minDelayMs,
      expiresAt - now - this.SESSION_WARNING_LEAD_MS,
      1000,
    );
    // setTimeout stores its delay as a signed 32-bit integer. A 30-day delay
    // overflows that range and fires at once, reopening the warning in a loop.
    // Wait in safe chunks and re-check the remaining time after each chunk.
    const delay = Math.min(this.MAX_TIMEOUT_MS, msUntilWarning);
    this.securityTimeout = setTimeout(() => {
      this.securityTimeout = null;
      if (!this.user?.id || this.preventShowSecurityPopup) return;
      const currentExpiry =
        this.sessionExpiresAt || Date.now() + this.SESSION_FULL_WINDOW_MS;
      const remainingUntilWarning =
        currentExpiry - Date.now() - this.SESSION_WARNING_LEAD_MS;
      if (remainingUntilWarning > 0) {
        this.updateLastSeenPeriodically();
        return;
      }
      if (!this.isUploadingFile) {
        this.isShowingSecurityPopup = true;
        this.startSecurityCountdown();
        this.showOverlay();
      }
    }, delay);
  }
  private dismissStaleSecurityWarning(): void {
    if (!this.isShowingSecurityPopup) return;
    this.isShowingSecurityPopup = false;
    this.stopSecurityCountdown();
    this.closeOverlay(false);
  }
  closeSecurityPopup() {
    this.isShowingSecurityPopup = false;
    this.stopSecurityCountdown();
    this.closeOverlay(false);
    // Re-arm the warning so the user keeps getting a chance to refresh before
    // the token actually expires. If it is already inside the warning window,
    // snooze instead of reopening on the next tick.
    const now = Date.now();
    const expiresAt =
      this.sessionExpiresAt || now + this.SESSION_FULL_WINDOW_MS;
    const msUntilWarning = expiresAt - now - this.SESSION_WARNING_LEAD_MS;
    this.updateLastSeenPeriodically(
      msUntilWarning <= 0 ? this.SECURITY_WARNING_SNOOZE_MS : 0,
    );
  }

  /** Refresh the "expires in" text every second while the popup is open. */
  private startSecurityCountdown() {
    this.stopSecurityCountdown();
    // After a reload the expiry mirror is unknown — estimate a full window
    // (the cookie token is re-validated/slid server-side on reload).
    if (!this.sessionExpiresAt) {
      this.sessionExpiresAt = Date.now() + this.SESSION_FULL_WINDOW_MS;
    }
    this.updateSessionRemainingText();
    this.securityCountdown = setInterval(
      () => this.updateSessionRemainingText(),
      1000,
    );
  }

  private stopSecurityCountdown() {
    if (this.securityCountdown) {
      clearInterval(this.securityCountdown);
      this.securityCountdown = null;
    }
  }

  updateSessionRemainingText() {
    const remaining = this.sessionExpiresAt - Date.now();
    if (remaining <= 0) {
      this.sessionRemainingText = "expired";
      return;
    }
    const totalSeconds = Math.round(remaining / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    this.sessionRemainingText =
      minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
  }
  /**
   * The Refresh action in the security popup: extend the current token to a
   * full idle window and restart the warning countdown. If the token has
   * already expired the renewal is refused and the login prompt takes over.
   */
  async refreshSecurityToken() {
    const renewed = await this.renewSessionIfDenied();
    if (renewed) {
      this.sessionExpiresAt = Date.now() + this.SESSION_FULL_WINDOW_MS;
      await this.updateLastSeen();
    } else {
      await this.updateLastSeen();
    }
    if (!this.user?.id) {
      // updateLastSeen() found a dead session and opened the login prompt.
      // Leave that prompt and its overlay in place.
      this.isShowingSecurityPopup = false;
      this.stopSecurityCountdown();
      return;
    }
    if (renewed) {
      this.showNotification(
        "Security token renewed. You\u2019re signed in for another 30 days.",
      );
    }
    this.closeSecurityPopup();
  }
  async updateLastSeen(user?: User) {
    const tmpUser = user ?? this.user;
    if (tmpUser?.id && !this.isUploadingFile) {
      const now = Date.now();
      // If we've updated less than 10s ago, skip the server call
      if (this.lastLastSeenUpdate && now - this.lastLastSeenUpdate < 10000) {
        tmpUser.lastSeen = new Date();
      } else {
        // perform server update and record timestamp (session token required)
        const res = await this.userService.updateLastSeen(
          tmpUser.id,
          await this.getSessionToken(),
        );
        this.lastLastSeenUpdate = now;
        tmpUser.lastSeen = new Date();
        // A 401 on the presence ping usually means the in-memory token is
        // stale — a newer login elsewhere evicted it (one token per user)
        // while a perfectly valid token still lives in the HttpOnly cookie
        // the server set at login. Recover via the cookie before treating the
        // session as dead: only when the cookie token is also refused is the
        // session genuinely expired.
        if (res?.status === 401) {
          const recovered = await this.userService.renewSession();
          if (recovered && "sessionToken" in recovered) {
            this.sessionToken = recovered.sessionToken;
            this.sessionExpiresAt = Date.now() + this.SESSION_FULL_WINDOW_MS;
            await SessionVault.save(this.sessionToken, this.user?.id ?? 0);
            // Retry the presence ping with the recovered token so last_seen
            // is updated and the server slides the token's expiry.
            await this.userService.updateLastSeen(
              tmpUser.id,
              recovered.sessionToken,
            );
            this.dismissStaleSecurityWarning();
          } else if (recovered === null) {
            // Definitively refused (401): the session is genuinely expired.
            await this.redirectToLoginAfterSessionExpiry();
          }
          // else: retryable transient failure — leave the session intact and
          // let the next ping (or the security popup) re-check. A heartbeat
          // hiccup must never log an otherwise-valid user out.
          this.updateLastSeenPeriodically();
          return;
        }
        // A successful presence ping extends the token to a full idle window
        // server-side — mirror it so the warning timer stays accurate.
        this.sessionExpiresAt = now + this.SESSION_PRESENCE_WINDOW_MS;
        this.dismissStaleSecurityWarning();
      }
    }
    this.updateLastSeenPeriodically();
  }

  /**
   * Extend the current session token to a full idle window (the server's
   * sliding renewal rule). Returns false when the token has already expired,
   * in which case the caller should show the login prompt.
   */
  private _renewingSession = false;
  async renewSessionIfDenied(): Promise<boolean> {
    if (!this.user?.id || this._renewingSession) return false;
    this._renewingSession = true;
    try {
      let res = await this.userService.renewSession(this.sessionToken);
      // A stale in-memory token (evicted by a newer login) is refused — retry
      // without a token so the server bridges the HttpOnly cookie instead.
      // The server only renews a still-valid token, so this can't resurrect a
      // genuinely expired session.
      if (!res || !("sessionToken" in res)) {
        res = await this.userService.renewSession();
      }
      if (res && "sessionToken" in res) {
        this.sessionToken = res.sessionToken;
        this.sessionExpiresAt = Date.now() + this.SESSION_FULL_WINDOW_MS;
        await SessionVault.save(this.sessionToken, this.user?.id ?? 0);
        return true;
      }
      return false;
    } finally {
      this._renewingSession = false;
    }
  }

  /**
   * A session that the server refused to renew is genuinely dead — clear the
   * local session state and pop an in-place login prompt instead of yanking
   * the user off their current view. Re-authenticating from the prompt mints
   * a fresh token (via the normal login flow) and the user carries on where
   * they were.
   */
  private _sessionExpiryRedirected = false;
  async redirectToLoginAfterSessionExpiry(
    message = "",
    continuation?: () => void,
  ): Promise<void> {
    if (this._sessionExpiryRedirected) {
      // The prompt is already open for this dead session; let another feature
      // attach what it wants to resume once the fresh login lands.
      if (message) this.loginPromptMessage = message;
      if (continuation) this.loginPromptContinuation = continuation;
      this.isShowingLoginPrompt = true;
      this.showOverlay();
      return;
    }
    this._sessionExpiryRedirected = true;
    try {
      // Best-effort revoke — the token is already dead, but this also clears
      // the HttpOnly BHUserToken cookie so the browser stops sending it.
      await this.userService.logout(this.sessionToken);
    } catch {
      // Ignore — the local cleanup below is what matters.
    }
    this.sessionToken = undefined;
    this.sessionExpiresAt = 0;
    if (this.sessionPingTimer) {
      clearInterval(this.sessionPingTimer);
      this.sessionPingTimer = null;
    }
    SessionVault.clear();
    this.deleteCookie("user");
    this.navigationComponent?.clearNotifications();
    this.user = undefined;
    // Rebuild the nav for the logged-out (guest) view.
    await this.getSelectedMenuItems();
    this.showNotification("Your session has expired. Please log in again.");
    // If the security-token warning is still on screen, dismiss it — the
    // token has already expired, so only the login prompt should be visible.
    this.isShowingSecurityPopup = false;
    this.stopSecurityCountdown();
    if (this.securityTimeout) {
      clearTimeout(this.securityTimeout);
      this.securityTimeout = null;
    }
    // A dead session is nobody's feature request, so it shows the expired copy
    // unless a caller asks for its own message/continuation (a feature can pass
    // what to resume once the fresh login lands).
    this.loginPromptMessage = message;
    this.loginPromptContinuation = continuation ?? null;
    this.isShowingLoginPrompt = true;
    this.showOverlay();
  }

  /** Message the shared login prompt shows; empty uses the session-expired copy. */
  loginPromptMessage = "";
  /** What to do once a login a feature asked for succeeds. */
  private loginPromptContinuation: (() => void) | null = null;

  /**
   * Ask the visitor to sign in, for any feature whose work needs an account.
   * The shared `app-prompt` login panel does the signing in, and `continuation`
   * runs when it closes with an account, so the action the player asked for is
   * not lost behind the prompt.
   */
  requestLogin(message: string, continuation?: () => void): void {
    this.loginPromptMessage = message;
    this.loginPromptContinuation = continuation ?? null;
    this.isShowingLoginPrompt = true;
    this.showOverlay();
  }

  /** Close the session-expired login prompt (after re-login or dismissal). */
  closeLoginPrompt() {
    this.isShowingLoginPrompt = false;
    this.closeOverlay();
    this.loginPromptMessage = "";
    const continuation = this.loginPromptContinuation;
    this.loginPromptContinuation = null;
    // Dismissing the prompt without signing in leaves the request undone.
    if (continuation && this.user?.id) continuation();
  }

  async isServerUp(): Promise<number> {
    const now = Date.now();
    if (this._serverUpCache !== null && now - this._serverUpCacheTime < 20000) {
      return this._serverUpCache;
    }

    try {
      // Create a timeout promise that rejects after 10 seconds
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("Timeout after 10 seconds")), 10000);
      });

      // Race the getUserCount call against the timeout
      const usersCount = await Promise.race([
        this.userService.getUserCount(),
        timeoutPromise,
      ]);

      const count = parseInt(usersCount ?? "0");
      const result = isNaN(count) || count == 0 ? -1 : count;
      this._serverUpCache = result;
      this._serverUpCacheTime = now;
      return result;
    } catch (error) {
      console.error("Server check failed:", error);
      return -1;
    }
  }
  async getLocation(user?: User) {
    if (user?.id && this.user?.id != user.id) {
      const res = await this.userService.getUserIpFromBackend(user.id);
      if (res) {
        return { ip: res.ip, city: res.city, country: res.country };
      }
    }
    if (this.location) {
      return this.location;
    } else {
      if (this.getCookie("location")) {
        this.location = JSON.parse(this.getCookie("location"));
      } else {
        await this.userService.getUserIp().then((res) => {
          if (res) {
            this.location = {
              ip: res.ip,
              city: res.city,
              country: res.country,
            };
            this.setCookie("location", JSON.stringify(this.location), 1);
            if (this.user && this.user.id) {
              this.userService.updateIPAddress(
                this.user.id,
                res.ip,
                res.city,
                res.country,
              );
            }
          }
        });
      }
      return this.location;
    }
  }
  async getUsersByUsernames(text: string): Promise<User[]> {
    const usernameRegex = /@(\w+)/g;
    const matches = text.match(usernameRegex) || [];
    const usernames = matches.map((match) => match.slice(1));

    // Example: Validate usernames with UserService
    const validUsers: User[] = [];
    for (const username of usernames) {
      const user = await this.userService.getUserByUsername(
        username,
        this.userCache,
      );
      if (user) validUsers.push(user);
    }
    return validUsers;
  }

  async handlePollCheckClicked() {
    if (this.isPollLoading) return;
    clearTimeout(this.debounceTimer);
    // mark loading immediately and disable UI for the relevant poll
    this.isPollLoading = true;
    // attempt to read componentId from hidden input right away to disable only that poll
    const initialComponentId =
      (document.getElementById("pollComponentId") as HTMLInputElement)?.value ??
      "";
    if (initialComponentId) {
      const container = this.getPollRenderTarget(initialComponentId);
      if (container) {
        container
          .querySelectorAll("input, button, label")
          .forEach((el: Element) => {
            try {
              if (
                el instanceof HTMLInputElement ||
                el instanceof HTMLButtonElement
              ) {
                (el as HTMLInputElement | HTMLButtonElement).disabled = true;
              } else if (el instanceof HTMLLabelElement) {
                (el as HTMLElement).style.pointerEvents = "none";
              } else {
                (el as HTMLElement).style.pointerEvents = "none";
              }
              (el as HTMLElement).classList.add("poll-disabled-by-loading");
            } catch (e) {}
          });
      }
    }

    this.debounceTimer = setTimeout(async () => {
      // Read basic hidden inputs
      const pollCheckIdElement = document.getElementById(
        "pollCheckId",
      ) as HTMLInputElement | null;
      const checkInputId = pollCheckIdElement
        ? pollCheckIdElement.value
        : undefined;
      const pollQuestion =
        (document.getElementById("pollQuestion") as HTMLInputElement)?.value ??
        "";
      const componentId =
        (document.getElementById("pollComponentId") as HTMLInputElement)
          ?.value ?? "";

      // First, prefer explicit pollValue hidden input if present (set by the onclick handlers)
      const pollValueElement = document.getElementById(
        "pollValue",
      ) as HTMLInputElement | null;
      const pollValueFromHidden = pollValueElement?.value;

      // Attempt to reliably find the chosen option's value.
      // Prefer a checked input inside the poll container, then the element referenced by pollCheckId,
      // then fall back to the label text for that input id.
      let checkValue: string | undefined = undefined;
      if (pollValueFromHidden && pollValueFromHidden.trim() !== "") {
        // Use provided pollValue as highest priority
        checkValue = pollValueFromHidden;
      }

      if (componentId) {
        const container = this.getPollRenderTarget(componentId);
        if (container) {
          // 1) find any checked input inside the container
          const checked = container.querySelector<HTMLInputElement>(
            'input[type="checkbox"]:checked, input[type="radio"]:checked',
          );
          if (checked && checked.value) {
            checkValue = checked.value;
          }

          // 2) if not found, but we were given an input id, try to find that input inside the container
          if (!checkValue && checkInputId) {
            const inputEl = container.querySelector<HTMLInputElement>(
              `#${checkInputId}`,
            );
            if (inputEl && inputEl.value) checkValue = inputEl.value;
          }
        }
      }

      // 3) global fallback: try to find element by id anywhere in document
      if (!checkValue && checkInputId) {
        const inputElGlobal = document.getElementById(
          checkInputId,
        ) as HTMLInputElement | null;
        if (inputElGlobal && inputElGlobal.value) {
          checkValue = inputElGlobal.value;
        } else {
          // 4) as a last resort, try the label text (sometimes inputs are missing value attributes)
          try {
            const label = document.querySelector<HTMLLabelElement>(
              `label[for="${checkInputId}"]`,
            );
            if (label) checkValue = label.textContent?.trim() ?? "";
          } catch (e) {
            /* ignore */
          }
        }
      }

      try {
        const res = await this.pollService.vote(
          this.user?.id ?? 0,
          checkValue ?? "",
          componentId,
        );
        this.pollResults = res;
        this.pollQuestion = pollQuestion;
        // Render results immediately in-place (bars + who voted + delete vote)
        // instead of opening the results popup panel — the poll itself becomes
        // the result view, shared across chat/socials/comments.
        const targetId = componentId ?? initialComponentId ?? "";
        if (targetId && res) {
          const total = res.totalVoters ?? res.totalVotes ?? 0;
          const mapped = {
            componentId: targetId,
            question: pollQuestion || "",
            options: (res.options ?? []).map((o: any) => {
              const voteCount = o.voteCount ?? o.VoteCount ?? 0;
              return {
                id: o.id ?? o.value ?? o.Value ?? "",
                text: o.text ?? o.value ?? o.Value ?? "",
                voteCount,
                percentage:
                  o.percentage ??
                  (total > 0 ? Math.round((voteCount / total) * 100) : 0),
              };
            }),
            userVotes: res.userVotes ?? [],
            totalVotes: total,
          };
          this.renderPollIntoElement(targetId, mapped, {
            includeVoters: true,
            includeDelete: true,
            safeQuestion: pollQuestion || "",
          });
        }
        // A vote resolves the peek — clear the viewing flag so the chat tick
        // resumes updating this poll normally.
        const vPrev = this._pollVoteData.get(targetId);
        if (vPrev)
          this._pollVoteData.set(targetId, {
            interactiveHtml: vPrev.interactiveHtml,
            signature: vPrev.signature,
          });
        this.changeDetectorRef.detectChanges();
      } catch (error) {
        console.error("Error updating poll:", error);
        alert("Failed to update poll. Please try again.");
      } finally {
        // re-enable the poll UI that we disabled earlier
        const finishedComponentId =
          (document.getElementById("pollComponentId") as HTMLInputElement)
            ?.value ??
          initialComponentId ??
          "";
        if (finishedComponentId) {
          const container = this.getPollRenderTarget(finishedComponentId);
          if (container) {
            container
              .querySelectorAll("input, button, label")
              .forEach((el: Element) => {
                try {
                  if (
                    el instanceof HTMLInputElement ||
                    el instanceof HTMLButtonElement
                  ) {
                    (el as HTMLInputElement | HTMLButtonElement).disabled =
                      false;
                  } else if (el instanceof HTMLLabelElement) {
                    (el as HTMLElement).style.pointerEvents = "";
                  } else {
                    (el as HTMLElement).style.pointerEvents = "";
                  }
                  (el as HTMLElement).classList.remove(
                    "poll-disabled-by-loading",
                  );
                } catch (e) {}
              });
          }
        }
        this.isPollLoading = false;
      }
    }, 100);
  }

  // 'View results' — peek at a poll's tallies WITHOUT voting. Fetches the
  // live results and renders them in place with a 'Back to voting' button,
  // so the interactive poll is never frozen by an unrelated vote. The chat
  // poll tick is told to leave this poll alone (viewing flag) until the user
  // votes or goes back.
  async handlePollViewResultsClicked() {
    if (this.isPollLoading) return;
    this.isPollLoading = true;
    const componentId =
      (document.getElementById("pollComponentId") as HTMLInputElement)?.value ??
      "";
    const question =
      (document.getElementById("pollQuestion") as HTMLInputElement)?.value ??
      "";
    try {
      const res = await this.pollService.getResults(componentId);
      if (!componentId || !res) return;
      this.pollResults = res;
      this.pollQuestion = question;
      const total = res.totalVoters ?? res.totalVotes ?? 0;
      const mapped = {
        componentId,
        question: question || "",
        options: (res.options ?? []).map((o: any) => {
          const voteCount = o.voteCount ?? o.VoteCount ?? 0;
          return {
            id: o.id ?? o.value ?? o.Value ?? "",
            text: o.text ?? o.value ?? o.Value ?? "",
            voteCount,
            percentage:
              o.percentage ??
              (total > 0 ? Math.round((voteCount / total) * 100) : 0),
          };
        }),
        userVotes: res.userVotes ?? [],
        totalVotes: total,
      };
      // Remember we're peeking so the chat tick leaves this poll alone.
      const prev = this._pollVoteData.get(componentId);
      this._pollVoteData.set(componentId, {
        interactiveHtml: prev?.interactiveHtml ?? "",
        signature: prev?.signature ?? "",
        viewingResults: true,
      });
      this.renderPollIntoElement(componentId, mapped, {
        includeVoters: true,
        backToVoting: true,
        safeQuestion: question || "",
      });
    } catch (e) {
      console.error("Error viewing poll results", e);
    } finally {
      this.isPollLoading = false;
    }
  }

  /** True while a poll is being peeked at via 'View results' (user hasn't
   *  voted yet). The chat poll tick skips re-rendering these so the peeked
   *  results aren't instantly replaced by the interactive view. */
  isPollViewingResults(componentId: string): boolean {
    return !!this._pollVoteData.get(componentId)?.viewingResults;
  }

  // 'Back to voting' — restore the interactive options of a poll whose results
  // were peeked at (or after voting), clearing the peek flag so the chat tick
  // resumes updating the poll normally.
  handlePollBackToVoting() {
    const componentId =
      (document.getElementById("pollComponentId") as HTMLInputElement)?.value ??
      "";
    const saved = this._pollVoteData.get(componentId);
    if (saved?.interactiveHtml) {
      const container = this.getPollRenderTarget(componentId);
      if (container)
        this.setPollContainerHtml(container, saved.interactiveHtml);
    }
    const prev = this._pollVoteData.get(componentId);
    if (prev)
      this._pollVoteData.set(componentId, {
        interactiveHtml: prev.interactiveHtml,
        signature: prev.signature,
      });
    this.pollResults = null;
  }

  // Close the poll popup and replace the original poll in the DOM with a completed-render version
  closePollPopup() {
    try {
      const componentId = (
        document.getElementById("pollComponentId") as HTMLInputElement
      )?.value;
      if (componentId && this.pollResults) {
        const container = this.getPollRenderTarget(componentId);
        if (container) {
          let pollHtml =
            `<div class="poll-container" data-component-id="${componentId}">` +
            `<div class="poll-question">${this.pollQuestion || ""}</div><div class="poll-options">`;

          const total = this.pollResults.totalVoters ?? 0;
          (this.pollResults.options || []).forEach(
            (option: any, index: number) => {
              const voteCount = option.voteCount ?? 0;
              const percentage =
                total > 0 ? Math.round((voteCount / total) * 100) : 0;
              pollHtml += `
              <div class="poll-option">
                <div class="option-text">${this.escapeHtml(option.value ?? "")}</div>
                <div class="poll-result">
                  <div class="poll-bar" style="width: ${percentage}%"></div>
                  <span class="poll-stats">${voteCount} votes (${percentage}%)</span>
                </div>
              </div>`;
            },
          );

          pollHtml += `</div><div class="poll-total">Total Votes: ${total}</div></div>`;
          this.setPollContainerHtml(container, pollHtml);
        }
      }
    } catch (err) {
      console.error("Error replacing poll in DOM", err);
    }

    // Close popup and cleanup
    this.pollChecked = false;
    this.pollResults = null;
    this.pollQuestion = "";
    this.closeOverlay();
  }

  // Render poll results inline inside the poll container (replaces interactive options)
  private renderPollResultsInDom(
    componentId: string,
    results: any,
    question: string,
  ) {
    try {
      if (!componentId || !results) return;
      const container = this.getPollRenderTarget(componentId);
      if (!container) return;

      let pollHtml =
        `<div class="poll-container" data-component-id="${componentId}">` +
        `<div class="poll-question">${this.escapeHtml(question || "")}</div><div class="poll-options">`;

      const total = results.totalVoters ?? 0;
      (results.options || []).forEach((option: any, index: number) => {
        const voteCount = option.voteCount ?? 0;
        const percentage =
          total > 0 ? Math.round((voteCount / total) * 100) : 0;
        pollHtml += `
          <div class="poll-option">
            <div class="option-text">${this.escapeHtml(option.value ?? "")}</div>
            <div class="poll-result">
              <div class="poll-bar" style="width: ${percentage}%"></div>
              <span class="poll-stats">${voteCount} votes (${percentage}%)</span>
            </div>
          </div>`;
      });

      pollHtml += `</div><div class="poll-total">Total Votes: ${total}</div></div>`;
      this.setPollContainerHtml(container, pollHtml);
    } catch (err) {
      console.error("Error rendering poll results in DOM", err);
    }
  }

  // Shared poll HTML builder: accepts a structured poll object and returns HTML
  public buildPollHtmlFromPollObject(poll: any, componentId: string): string {
    if (!poll) return "";
    const question = this.escapeHtml(poll.question ?? "");
    const total =
      poll.totalVotes ??
      poll.total ??
      (poll.options || []).reduce(
        (s: number, o: any) => s + (o.voteCount ?? 0),
        0,
      );
    const userHasVoted = !!(
      poll.userHasVoted ||
      (poll.userVotes && poll.userVotes.length > 0) ||
      poll.hasVoted
    );

    let html = `<div class="poll-container" data-component-id="${componentId}"><div class="poll-question">${question}</div><div class="poll-options">`;

    (poll.options || []).forEach((opt: any, idx: number) => {
      const voteCount = opt.voteCount ?? opt.VoteCount ?? 0;
      const percentage =
        total > 0
          ? Math.round((voteCount / total) * 100)
          : (opt.percentage ?? 0);
      const text = this.escapeHtml(opt.text ?? opt.value ?? opt.Value ?? "");

      if (userHasVoted) {
        html += `<div class="poll-option"><div class="poll-option-text">${text}</div><div class="poll-result"><div class="poll-bar" style="width: ${percentage}%"></div><span class="poll-stats">${voteCount} votes (${percentage}%)</span></div></div>`;
      } else {
        const esc = ("" + text).replace(/'/g, "");
        const inputId = `poll-option-${componentId}_${idx}`;
        html += `<div class="poll-option"><div class="poll-option-interactive"><input type="checkbox" value="${text}" id="${inputId}" name="${inputId}" onClick="document.getElementById('pollCheckId').value='${inputId}';document.getElementById('pollValue').value='${esc}';document.getElementById('pollQuestion').value='${this.htmlEncodeForInput(question)}';document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollCheckClickedButton').click()"><label for="${inputId}" onClick="document.getElementById('pollCheckId').value='${inputId}';document.getElementById('pollValue').value='${esc}';document.getElementById('pollQuestion').value='${this.htmlEncodeForInput(question)}';document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollCheckClickedButton').click()">${text}</label></div></div>`;
      }
    });

    html += `</div>`;
    if (!userHasVoted) {
      // Same 'View results' affordance as processPolls — peek at tallies
      // without voting; the interactive HTML is saved so it can be restored.
      const safeQ = this.htmlEncodeForInput(question);
      html += `<div class="poll-controls"><button type="button" class="poll-view-results" onclick="document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollQuestion').value='${safeQ}';document.getElementById('pollViewResultsButton').click()">View results</button></div>`;
      this._pollVoteData.set(componentId, {
        interactiveHtml: html + "</div>",
        signature: "",
      });
    }
    html += `<div class="poll-total">Total Votes: ${total}</div></div>`;
    return html;
  }

  // Resolve the DOM element a poll render should update. The componentId may
  // point at an OUTER wrapper (chat's messageText{id} sits on the message ROW,
  // not on the poll itself), so prefer the nested .poll-container when present
  // — this keeps the message bubble and surrounding markup intact instead of
  // replacing the whole row with a bare poll that floats in the chat background.
  private getPollRenderTarget(componentId: string): HTMLElement | null {
    const el = document.getElementById(componentId);
    if (!el) return null;
    if (el.classList && el.classList.contains("poll-container")) return el;
    const nested = el.querySelector(".poll-container");
    return (nested as HTMLElement) || el;
  }

  // Set poll HTML into a container. When the target is already a .poll-container
  // (chat renders polls inside the message bubble), strip the wrapper from the
  // incoming HTML so we don't end up with nested containers.
  private setPollContainerHtml(
    container: HTMLElement,
    wrappedHtml: string,
  ): void {
    if (container.classList && container.classList.contains("poll-container")) {
      const tmp = document.createElement("div");
      tmp.innerHTML = wrappedHtml;
      const inner = tmp.querySelector(".poll-container");
      container.innerHTML = inner ? inner.innerHTML : wrappedHtml;
    } else {
      container.innerHTML = wrappedHtml;
    }
  }

  // Render a poll object into the DOM element with id == componentId.
  // options: { includeVoters?: boolean, includeDelete?: boolean, safeQuestion?: string }
  public renderPollIntoElement(
    componentId: string,
    poll: any,
    options?: any,
  ): void {
    try {
      if (!componentId || !poll) return;
      const container = this.getPollRenderTarget(componentId);
      if (!container) return;

      const html = this.buildPollHtmlFromPollObject(poll, componentId);
      this.setPollContainerHtml(container, html);

      // Append voter list if requested
      if (options?.includeVoters && poll.userVotes && poll.userVotes.length) {
        let votersHtml = `<div class="poll-voters">Voted: `;
        const voters: string[] = [];
        for (const v of poll.userVotes) {
          try {
            const uname =
              v.username || v.Username || (v.user && v.user.username) || "";
            if (!uname) continue;
            const safeName = ("" + uname).replace(/'/g, "");
            // Avatar chip when /Poll/Results returned a display picture — the
            // path is '{folder}/{filename}' and is served from the uploads root
            // (same direct-link format used across the app).
            const dp =
              v.displayPicture ||
              v.DisplayPicture ||
              (v.user && (v.user.displayPicture || v.user.DisplayPicture)) ||
              "";
            // The voter's user id (when the results endpoint returns one) powers
            // the hover card attached below.
            const uid =
              v.userId || v.UserId || (v.user && (v.user.id || v.user.Id)) || 0;
            const avatar = dp
              ? `<img class=\"poll-voter-avatar\" src=\"https://bughosted.com/assets/Uploads/${encodeURIComponent(dp)}\" alt=\"\" loading=\"lazy\">`
              : "";
            voters.push(
              `<span class=\"poll-voter\"${uid ? ` data-user-id=\"${uid}\"` : ""}>${avatar}<span class=\"userMentionSpan\" onClick=\"document.getElementById('userMentionInput').value='${safeName}';document.getElementById('userMentionButton').click()\">@${safeName}</span></span>`,
            );
          } catch {
            continue;
          }
        }
        votersHtml += voters.join(" ") + `</div>`;
        container.insertAdjacentHTML("beforeend", votersHtml);
        // Hover card on each voter chip — reuses the app-user-tag hover-picture
        // plumbing (showUserTagButton + hidden X/Y/UserId inputs) so hovering a
        // voter avatar opens the same profile preview card, with a link to the
        // voter's profile.
        try {
          container
            .querySelectorAll<HTMLElement>(".poll-voter[data-user-id]")
            .forEach((el) => {
              const voterId = parseInt(
                el.getAttribute("data-user-id") || "0",
                10,
              );
              if (!voterId) return;
              el.addEventListener("mouseenter", (e) =>
                this.showVoterUserTag(e as MouseEvent, voterId),
              );
              el.addEventListener("mouseleave", () => this.hideVoterUserTag());
            });
        } catch {
          /* non-fatal */
        }
      }

      // Append delete control if requested
      if (options?.includeDelete) {
        const safeQuestion = options?.safeQuestion ?? "";
        container.insertAdjacentHTML(
          "beforeend",
          `<div class="pollControls"><button onclick="document.getElementById('pollQuestion').value='${safeQuestion}';document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollDeleteButton').click();">Delete vote</button></div>`,
        );
      }
      // Append 'Back to voting' when the results were peeked at without voting
      // (or right after voting), so the poll never freezes on the results.
      if (options?.backToVoting) {
        const safeQuestion = options?.safeQuestion ?? "";
        container.insertAdjacentHTML(
          "beforeend",
          `<div class="poll-controls"><button type="button" class="poll-back-to-voting" onclick="document.getElementById('pollQuestion').value='${safeQuestion}';document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollBackToVotingButton').click()">Back to voting</button></div>`,
        );
      }
    } catch (err) {
      console.error("Error in renderPollIntoElement", err);
    }
  }

  private escapeHtml(input: string): string {
    return (
      input
        ?.toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        ?.replace(/"/g, "&quot;") || ""
    );
  }
  async handlePollDeleteClicked() {
    const componentId = (
      document.getElementById("pollComponentId") as HTMLInputElement
    ).value;

    try {
      const res = await this.pollService.deleteVote(
        this.user?.id ?? 0,
        componentId,
      );
      if (res) {
        this.showNotification(res);
      } else {
        this.showNotification("Error deleting vote.");
      }

      // Re-render the poll client-side to remove the user's vote without fetching updated data.
      // Strategy: find the poll container by componentId, extract the question and option texts
      // (strip any "(X votes, Y%)" suffixes), then rebuild the interactive poll HTML (checkboxes)
      // and decrement the displayed total votes by 1 if present.
      try {
        const container = this.getPollRenderTarget(componentId);
        if (container) {
          const qEl = container.querySelector(
            ".poll-question",
          ) as HTMLElement | null;
          const question = qEl ? (qEl.textContent ?? "").trim() : "";

          const optionEls = Array.from(
            container.querySelectorAll(".poll-option"),
          ) as HTMLElement[];
          const options: string[] = optionEls
            .map((optEl) => {
              // Prefer label text if available
              const lbl = optEl.querySelector("label") as HTMLElement | null;
              let txt = lbl
                ? (lbl.textContent ?? "")
                : (optEl.textContent ?? "");
              // Remove common vote-summary suffix like " (123 votes, 45%)" or " (123 votes)"
              txt = txt
                .replace(/\s*\(\d+\s*votes?,\s*\d+%?\)/i, "")
                .replace(/\s*\(\d+\s*votes?\)/i, "")
                .trim();
              return txt;
            })
            .filter((t) => t && t.length > 0);

          // Build interactive poll HTML similar to how polls are generated elsewhere
          let pollHtml =
            `<div class="poll-container" data-component-id="${componentId}">` +
            `<div class="poll-question">${this.escapeHtml(question)}</div><div class="poll-options">`;

          options.forEach((opt, idx) => {
            const pollId = `poll_${componentId}_${idx}`;
            const escOpt = ("" + opt).replace(/'/g, "");
            pollHtml += `\n  <div class="poll-option">\n    <div class=\"poll-option-interactive\">\n      <input type=\"checkbox\" value=\"${this.escapeHtml(opt)}\" id=\"poll-option-${pollId}\" name=\"poll-options-${pollId}\" onClick=\"document.getElementById('pollValue').value='${escOpt}';document.getElementById('pollCheckId').value='poll-option-${pollId}';document.getElementById('pollQuestion').value='${this.htmlEncodeForInput(question)}';document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollCheckClickedButton').click()\">\n      <label for=\"poll-option-${pollId}\" onClick=\"document.getElementById('pollValue').value='${escOpt}';document.getElementById('pollCheckId').value='poll-option-${pollId}';document.getElementById('pollQuestion').value='${this.htmlEncodeForInput(question)}';document.getElementById('pollComponentId').value='${componentId}';document.getElementById('pollCheckClickedButton').click()\">${this.escapeHtml(opt)}</label>\n    </div>\n  </div>`;
          });

          pollHtml += `</div>`;

          // Attempt to decrement the total votes display if present; hide it if total becomes 0
          const totalEl = container.querySelector(
            ".poll-total",
          ) as HTMLElement | null;
          if (totalEl) {
            const m = (totalEl.textContent ?? "").match(
              /Total Votes:\s*(\d+)/i,
            );
            let total = m ? parseInt(m[1]) : 0;
            total = Math.max(0, total - 1);
            if (total > 0) {
              pollHtml += `<div class="poll-total">Total Votes: ${total}</div>`;
            }
            // if total === 0, omit the poll-total element entirely to hide vote summaries
          }

          pollHtml += `</div>`;
          this.setPollContainerHtml(container, pollHtml);
        }
      } catch (domErr) {
        console.error("Error updating poll DOM after delete:", domErr);
      }
    } catch (error) {
      console.error("Error updating poll:", error);
      alert("Failed to update poll. Please try again.");
    }
  }

  async handleUserMention() {
    const username = (
      document.getElementById("userMentionInput") as HTMLInputElement
    ).value.trim();
    this.selectedUsername = username;

    if (this.userIdCache.has(username)) {
      const cachedUserId = this.userIdCache.get(username);
      this.createComponent("User", {
        userId: cachedUserId,
        previousComponent: this.currentComponent,
        previousComponentParameters: this.currentComponentParameters,
      });
      return;
    }

    try {
      const user = await this.userService.getUserByUsername(
        username,
        this.userCache,
      );
      if (user) {
        // Store in cache
        this.userIdCache.set(username, user.id ?? 0);

        this.createComponent("User", {
          userId: user.id,
          previousComponent: this.currentComponent,
          previousComponentParameters: this.currentComponentParameters,
        });
      }
    } catch (error) {
      console.error("Error fetching user:", error);
      this.showNotification("User not found!");
    }
  }

  parseInteger(value: any): number {
    const parsedValue = parseInt(value, 10);
    return isNaN(parsedValue) ? 0 : parsedValue;
  }
  userTagUserLoaded(user?: User) {
    //console.log("User tag user loaded", user);
    this.popupUserTagUser = user;
    setTimeout(() => {
      this.userTagPopupMediaViewer?.reloadMedia(true);
    }, 50);
  }

  // 'View profile' link on the hover card — opens the user's page in a new
  // tab, matching app-user-tag's openToUserUrl behavior.
  openUserTagProfile(event?: Event) {
    event?.stopPropagation();
    const input = document.getElementById(
      "showUserTagUserId",
    ) as HTMLInputElement | null;
    const id =
      this.popupUserTagUser?.id ?? (input ? this.parseInteger(input.value) : 0);
    if (id && id !== 0) {
      const url = `https://bughosted.com/User/${id}`;
      try {
        window.open(url, "_blank", "noopener");
      } catch (e) {
        window.location.href = url;
      }
    }
  }
  chatTagLoaded(chat?: PublicChatInfo) {
    this.popupChatTag = chat;
  }
  isUserOnline(lastSeen: string | Date | undefined): boolean {
    if (lastSeen === null || lastSeen === undefined) return false;

    // If we receive a Date object, compare directly
    if (lastSeen instanceof Date) {
      if (isNaN(lastSeen.getTime())) return false;
      const minutesAgo = (Date.now() - lastSeen.getTime()) / 60000;
      return minutesAgo < 10;
    }

    // At this point lastSeen is a string
    const ls = lastSeen as string;
    if (!ls) return false;

    // If an ISO timestamp (e.g. "2026-02-04T16:26:59"), parse as UTC and compare to now
    const isoLike = /^\d{4}-\d{2}-\d{2}T/.test(ls);
    if (isoLike) {
      // If the timestamp has no timezone (e.g. "2026-02-04T17:26:51"),
      // treat it as UTC by appending 'Z' so Date parses it as UTC.
      const hasTZ = /Z$|[+-]\d{2}:?\d{2}$/.test(ls);
      const parseStr = hasTZ ? ls : ls + "Z";
      const d = new Date(parseStr);
      if (isNaN(d.getTime())) return false;
      const minutesAgo = (Date.now() - d.getTime()) / 60000;
      return minutesAgo < 10;
    }

    // Fallback: parse duration string like "2d 8h 51m" into minutes
    let days = 0,
      hours = 0,
      minutes = 0;
    const dayMatch = ls.match(/(\d+)d/);
    if (dayMatch) days = parseInt(dayMatch[1], 10) || 0;
    const hourMatch = ls.match(/(\d+)h/);
    if (hourMatch) hours = parseInt(hourMatch[1], 10) || 0;
    const minuteMatch = ls.match(/(\d+)m/);
    if (minuteMatch) minutes = parseInt(minuteMatch[1], 10) || 0;
    minutes = days * 24 * 60 + hours * 60 + minutes;
    return minutes < 10;
  }
  getMenuItemDescription(title: string): string {
    const found = this.navigationItemDescriptions?.find(
      (item) => item.title === title,
    );
    return found?.content ?? "No description available.";
  }

  decodeInlineLinks(text: string): string {
    if (!text) return text;
    const forbidden = new Set(["b", "/b", "i", "/i", "u", "/u", "*", "/*"]);
    // Skip formatting tokens such as [b] or [/*] so a bold link like
    // [b][Recipe][https://...][/b] decodes the title pair, not [b][Recipe].
    const linkRegex = /\[(?!\/?(?:b|i|u)\b|\/?\*)([^\]]+)\]\[([^\]]+)\]/gi;
    return text.replace(linkRegex, (match, label, url) => {
      if (!url) return match;
      const key = (url + "").trim().toLowerCase();
      if (forbidden.has(key)) return match; // skip formatting tokens
      const safeUrl = this.ensureUrlHasProtocol(url)
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const safeLabel = String(label)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="cursorPointer generated-link">${safeLabel}</a>`;
    });
  }

  ensureUrlHasProtocol(url: string): string {
    if (!url) return url;
    if (/^https?:\/\//i.test(url)) return url;
    return "https://" + url;
  }

  setYoutubeSearchResults(keyword: string, results: YoutubeVideo[]) {
    this.youtubeSearchKeyword = (keyword || "").trim();
    this.youtubeSearchResults = Array.isArray(results) ? results : [];
    this.resetYoutubeSearchClearTimer();
  }

  private resetYoutubeSearchClearTimer() {
    if (this.youtubeSearchClearTimer) {
      clearTimeout(this.youtubeSearchClearTimer);
    }
    this.youtubeSearchClearTimer = setTimeout(
      () => this.clearYoutubeSearchResults(),
      5 * 60 * 1000,
    );
  }

  clearYoutubeSearchResults() {
    this.youtubeSearchResults = [];
    this.youtubeSearchKeyword = "";
    if (this.youtubeSearchClearTimer) {
      clearTimeout(this.youtubeSearchClearTimer);
    }
    this.youtubeSearchClearTimer = undefined;
  }

  getYoutubeSearchResults(): YoutubeVideo[] {
    return this.youtubeSearchResults;
  }
  getYoutubeSearchKeyword(): string | undefined {
    return this.youtubeSearchKeyword != ""
      ? this.youtubeSearchKeyword
      : undefined;
  }
  get isLeftPanelIncluded(): boolean {
    const current = this.currentComponent ?? "";
    const excluded =
      this.excludedExtendedNavigationComponents.includes(current) ||
      this.excludedExtendedNavigationComponents.includes(
        `${current}Component`,
      ) ||
      current.toLowerCase() === "meta";
    return (
      this.isDesktop &&
      (this.navigationComponent?.navbarCollapsed ?? false) &&
      !excluded
    );
  }

  get isFlexPanel(): boolean {
    return (
      this.isDesktop &&
      (this.navigationComponent?.navbarCollapsed ?? false) &&
      !(
        this.unflexedNavigationComponents.includes(
          this.currentComponent + "Component",
        ) || this.unflexedNavigationComponents.includes(this.currentComponent)
      )
    );
  }

  get isCenteredComponent(): boolean {
    return (
      this.centeredComponents.includes(this.currentComponent + "Component") ||
      this.centeredComponents.includes(this.currentComponent)
    );
  }

  onLeftResizerDown(event: MouseEvent | TouchEvent) {
    event.preventDefault();
    const clientX = (event as TouchEvent).touches
      ? (event as TouchEvent).touches[0].clientX
      : (event as MouseEvent).clientX;
    this._isResizingLeftPanel = true;
    this._resizeStartX = clientX;
    this._resizeStartWidth = this.leftPanelWidth;
    window.addEventListener("mousemove", this._onLeftResizerMove);
    window.addEventListener("mouseup", this._onLeftResizerUp);
    window.addEventListener("touchmove", this._onLeftResizerMove, {
      passive: false,
    });
    window.addEventListener("touchend", this._onLeftResizerUp);
  }

  private _onLeftResizerMove = (e: MouseEvent | TouchEvent) => {
    if (!this._isResizingLeftPanel) return;
    const clientX = (e as TouchEvent).touches
      ? (e as TouchEvent).touches[0].clientX
      : (e as MouseEvent).clientX;
    const delta = clientX - this._resizeStartX;
    let newWidth = this._resizeStartWidth + delta;
    newWidth = Math.max(
      this.minLeftPanelWidth,
      Math.min(this.maxLeftPanelWidth, newWidth),
    );
    this.leftPanelWidth = Math.round(newWidth);
    try {
      window.localStorage.setItem(
        "leftPanelWidth",
        String(this.leftPanelWidth),
      );
    } catch {}
    this.changeDetectorRef.markForCheck();
  };

  private _onLeftResizerUp = (_: MouseEvent | TouchEvent) => {
    this._isResizingLeftPanel = false;
    window.removeEventListener("mousemove", this._onLeftResizerMove);
    window.removeEventListener("mouseup", this._onLeftResizerUp);
    window.removeEventListener("touchmove", this._onLeftResizerMove);
    window.removeEventListener("touchend", this._onLeftResizerUp);
  };
  notifyYoutubeSearchOpened() {
    if (this.youtubeSearchResults && this.youtubeSearchResults.length) {
      this.resetYoutubeSearchClearTimer();
    }
  }

  fullscreenYoutubePopup() {
    const youtubePopup = document.getElementById("youtubeIframe");
    if (youtubePopup) {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        youtubePopup.requestFullscreen().catch((err) => {
          console.error("Error attempting to enable full-screen mode:", err);
        });
      }
    } else {
      console.error("YouTube popup element not found.");
    }
  }
}

const TIMED_GREETING_MESSAGES: Readonly<Record<number, readonly string[]>> = {
  0: [
    "Midnight madness in progress, {name}. Stay curious.",
    "Still up, {name}? The night is quiet.",
    "The witching hour suits you, {name}.",
  ],
  1: [
    "One in the morning, {name}. The world is asleep.",
    "Late-night focus, {name}. Keep it calm.",
    "The stars are out, {name}. So are you.",
  ],
  2: [
    "Two o'clock, {name}. Even the bugs are resting.",
    "Deep night, {name}. Take it slow.",
    "The quiet hours belong to you, {name}.",
  ],
  3: [
    "Three in the morning, {name}. Dawn is close.",
    "The night shift salutes you, {name}.",
    "Still going, {name}? Respect.",
  ],
  4: [
    "Four o'clock, {name}. First light is near.",
    "The early hours are yours, {name}.",
    "A quiet start, {name}. Good to see you.",
  ],
  5: [
    "Five in the morning, {name}. The day is waking.",
    "First light soon, {name}.",
    "Early start, {name}. Nice.",
  ],
  6: [
    "Early bird special, {name}! Perfect start to your day!",
    "Six o'clock, {name}. The sun is up.",
    "Morning has broken, {name}.",
  ],
  7: [
    "Hop to it, {name}! You've got a great start today.",
    "Seven o'clock, {name}. Time to move.",
    "Good morning, {name}. The day is fresh.",
  ],
  8: [
    "Coffee is brewing, {name} - ready to conquer the day?",
    "Eight o'clock, {name}. Let's get going.",
    "Morning rush, {name}. You've got this.",
  ],
  9: [
    "Rise and shine, {name}! Morning energy!",
    "Nine o'clock, {name}. The day is in gear.",
    "Good morning, {name}. Make it count.",
  ],
  10: [
    "Morning energy, {name}! Starting strong!",
    "Ten o'clock, {name}. Keep the momentum.",
    "Mid-morning, {name}. You're doing fine.",
  ],
  11: [
    "Eleven o'clock, {name}. Almost lunch.",
    "Late morning, {name}. Stay sharp.",
    "One more hour, {name}. You've got this.",
  ],
  12: [
    "Lunch break time, {name} - enjoy your meal!",
    "Noon, {name}. Take a breather.",
    "Midday, {name}. Fuel up.",
  ],
  13: [
    "One o'clock, {name}. Afternoon begins.",
    "Post-lunch, {name}. Easy does it.",
    "Early afternoon, {name}. Keep it steady.",
  ],
  14: [
    "Afternoon drive, {name}! Keep it going!",
    "Two o'clock, {name}. The day is rolling.",
    "Afternoon, {name}. Stay on track.",
  ],
  15: [
    "Three o'clock, {name}. The home stretch begins.",
    "Mid-afternoon, {name}. Keep going.",
    "Afternoon, {name}. You're doing well.",
  ],
  16: [
    "Four o'clock, {name}. The day is winding down.",
    "Late afternoon, {name}. Almost there.",
    "Afternoon, {name}. Finish strong.",
  ],
  17: [
    "Five o'clock, {name}. The day is done.",
    "Evening is near, {name}.",
    "Time to clock out, {name}.",
  ],
  18: [
    "Evening vibes only, {name}!",
    "Six o'clock, {name}. The night begins.",
    "Good evening, {name}. Relax.",
  ],
  19: [
    "Seven o'clock, {name}. Evening is here.",
    "Good evening, {name}. Take it easy.",
    "Night is coming, {name}.",
  ],
  20: [
    "Eight o'clock, {name}. The night is young.",
    "Evening, {name}. Enjoy the quiet.",
    "Good evening, {name}. Unwind.",
  ],
  21: [
    "Nine o'clock, {name}. The day is closing.",
    "Late evening, {name}. Rest soon.",
    "Good night soon, {name}.",
  ],
  22: [
    "Ten o'clock, {name}. The night is calm.",
    "Late night, {name}. Take care.",
    "The day is done, {name}.",
  ],
  23: [
    "Eleven o'clock, {name}. Almost midnight.",
    "Late night, {name}. Rest when you can.",
    "The night is quiet, {name}.",
  ],
};
