import {
  Component, OnInit, OnDestroy, AfterViewInit,
  ElementRef, ViewChild, HostListener, NgZone,
  EventEmitter, Input, Output
} from '@angular/core';
import { SocialService } from '../../services/social.service';
import { EncryptionService } from '../../services/encryption.service';
import { CrawlerService } from '../../services/crawler.service';
import { NewsService } from '../../services/news.service';
import { CommentService } from '../../services/comment.service';
import { FileComment } from '../../services/datacontracts/file/file-comment';
import { NewsPin } from '../../services/datacontracts/news/news-data';
import { Story } from '../../services/datacontracts/social/story';
import { TileCacheService } from '../../services/tile-cache.service';
import { FlightService } from '../../services/flight.service';
import { TrackedFlight } from '../../services/datacontracts/flight';
import { UserService, UserWithLocation } from '../../services/user.service';
import { GlobePingService, GlobeUserPing } from '../../services/globe-ping.service';
import { FileService } from '../../services/file.service';
import { User } from '../../services/datacontracts/user/user';
import { CITY_COORDS, COUNTRY_COORDS, OCEANS_AND_LAKES, TOWN_COORDS } from './coordinates';
import { findPlaceMentions, PlaceMention } from './place-mentions';

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;

uniform sampler2D u_tex;
uniform sampler2D u_detailTex;
uniform mat3      u_rot;
uniform float     u_camDist;
uniform vec2      u_resolution;
uniform float     u_detailEnabled;
uniform float     u_detailZoom;
uniform float     u_detailOriginX;
uniform float     u_detailOriginY;
uniform float     u_detailCols;
uniform float     u_detailRows;

const float PI = 3.14159265358979;

void main() {
  float fov = 35.0 * PI / 180.0;
  float f   = 1.0 / tan(fov * 0.5);
  float asp = u_resolution.x / u_resolution.y;
  vec3 rayDir = normalize(vec3(v_uv.x * asp / f, v_uv.y / f, -1.0));

  vec3 camPos = vec3(0.0, 0.0, u_camDist);
  float a    = dot(rayDir, rayDir);
  float b    = 2.0 * dot(camPos, rayDir);
  float c    = dot(camPos, camPos) - 1.0;
  float disc = b*b - 4.0*a*c;
  if (disc < 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.05, 0.0); return; }

  float t  = (-b - sqrt(disc)) / (2.0*a);
  vec3 hit = camPos + t * rayDir;
  vec3 p   = u_rot * hit;

  float lon = atan(p.x, p.z);
  float lat = asin(clamp(p.y, -1.0, 1.0));
  float u   = (lon / (2.0*PI)) + 0.5;
  float v   = 0.5 - (lat / PI);

  vec4 baseColor = texture2D(u_tex, vec2(u, v));

  if (u_detailEnabled > 0.5) {
    float n = exp2(u_detailZoom);
    float mercLat = clamp(lat, -1.48442223, 1.48442223);
    float tileX = ((lon + PI) / (2.0 * PI)) * n;
    float tileY = (1.0 - log(tan(mercLat) + (1.0 / cos(mercLat))) / PI) * 0.5 * n;
    float dx = mod(tileX - u_detailOriginX + n, n);
    float dy = tileY - u_detailOriginY;

    if (dx >= 0.0 && dx < u_detailCols && dy >= 0.0 && dy < u_detailRows) {
      vec4 detailColor = texture2D(u_detailTex, vec2(dx / u_detailCols, dy / u_detailRows));
      if (detailColor.a > 0.1) {
        baseColor = detailColor;
      }
    }
  }

  gl_FragColor = baseColor;
}
`;

export interface Arc {
  from: { lat: number; lon: number };
  to: { lat: number; lon: number };
  color?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export interface GlobePing {
  id?: string | number;
  label?: string;
  lat?: number;
  lon?: number;
  city?: string;
  country?: string;
  zoom?: number;
  data?: unknown;
}

export interface ResolvedGlobePing {
  id: string;
  lat: number;
  lon: number;
  label: string;
  zoom: number;
  source: 'story' | 'custom' | 'news' | 'user';
  story?: Story;
  newsPin?: NewsPin;
  user?: User;
  data?: unknown;
  city?: string;
  country?: string;
}

// Ping type colors array - keeps all colors in one place for easy maintenance
const pingTypeColors = [
  '255, 80, 80',      // Story (red)
  '255, 180, 50',     // News (orange) 
  '80, 160, 255',     // User (blue)
  '74, 170, 255',     // Custom (light blue)
  '255, 100, 100',    // City (lighter red)
  '255, 200, 100',    // Country (lighter orange)
  '100, 200, 100',    // Town (light green)
];

@Component({
  selector: 'app-globe',
  templateUrl: './globe.component.html',
  styleUrls: ['./globe.component.css'],
  standalone: false
})
export class GlobeComponent implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild('globeCanvas') private globeCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('detailCanvas') private detailCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('pinCanvas') private pinCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('editLatInput') private editLatInput!: ElementRef<HTMLInputElement>;
  @ViewChild('editLonInput') private editLonInput!: ElementRef<HTMLInputElement>;

  // ---- public state -------------------------------------------------------
  zoomSliderValue = 30;
  isLoading = false;
  minDate: Date = new Date(0);
  maxDate: Date = new Date();
  /** The two knobs of the story date-range bar: percent of the timeline, 0 = oldest. */
  dateFilterStart = 0;
  dateFilterEnd = 100;
  filteredStories: Story[] = [];
  showStoriesPins = true;
  showNewsPins = true;
  showUsersPins = true;
  showFlightsPins = true;
  // User-placed custom pings (shared across all users) + their data-panel toggle.
  showCustomPings = true;
  userPings: GlobeUserPing[] = [];
  showCityCoords = false;
  showCountryCoords = false;
  showTownCoords = false;
  showWaterPins = false;
  readonly OCEANS_AND_LAKES = OCEANS_AND_LAKES;
  generalTab: 'locations' | 'water' | 'tomtom' = 'locations';
  showTomTomTraffic = false;
  showTomTomIncidents = false;
  showTomTomFuel = false;
  tomTomLoading = false;
  tomTomError = '';
  tomTomIncidents: Array<{ id: string; lat: number; lon: number; category?: number; delay?: number; road?: string; description?: string }> = [];
  tomTomFuelStations: Array<{ id: string; name: string; lat: number; lon: number; address?: string }> = [];
  tomTomLocation: { label: string; lat: number; lon: number } | null = null;
  tomTomFlowSegment: any = null;
  tomTomAttribution = 'Traffic and place data © TomTom';
  private tomTomRequestStamp = 0;
  private tomTomLastFetchAt = 0;
  private tomTomReverseLookupAt = 0;
  private tomTomReverseCache = new Map<string, string>();
  private tomTomReverseRequestStamp = 0;
  private tomTomFlowRequestStamp = 0;
  private tomTomTrafficTileKeys = new Set<string>();
  private tomTomTrafficTiles = new Map<string, { bitmap: ImageBitmap; fetchedAt: number }>();
  private tomTomTrafficTileCacheOrder: string[] = [];
  private tomTomPendingTrafficTiles = new Set<string>();
  private tomTomTrafficTileFailures = new Map<string, number>();
  private tomTomTrafficTileRetryAt = new Map<string, number>();
  private tomTomTrafficTileRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private tomTomTrafficTileRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private tomTomTrafficTileRefreshGeneration = 0;
  private readonly TOMTOM_TRAFFIC_TILE_CACHE_LIMIT = 64;
  private readonly TOMTOM_MAX_TRAFFIC_TILE_REQUESTS = 4;
  private tomTomLastCenter: { lat: number; lon: number; zoom: number } | null = null;
  searchQuery: string = '';
  filteredCityCoords: Record<string, [number, number]> = {};
  filteredTownCoords: Record<string, [number, number]> = {};
  filteredCountryCoords: Record<string, [number, number]> = {};
  @Input() set pings(value: GlobePing[] | null | undefined) {
    this.customPings = Array.isArray(value) ? value : [];
  }
  @Input() arcs: Arc[] = [];

  /**
   * A place to open on, handed over when a post's location link opens the globe.
   * The globe may not be built yet when it arrives — and its own "centre on my
   * location" runs during init — so the request waits until the view is up.
   */
  @Input() set focusLocation(value: { lat: number; lon: number; label?: string } | null | undefined) {
    if (!value || !Number.isFinite(value.lat) || !Number.isFinite(value.lon)) return;
    this.pendingFocus = { lat: value.lat, lon: value.lon, label: value.label };
    if (this.viewReady) this.applyPendingFocus();
  }
  private pendingFocus: { lat: number; lon: number; label?: string } | null = null;
  private viewReady = false;

  @Input() inputtedParentRef: any;
  @Output() isLoadingEvent = new EventEmitter<boolean>();
  @Output() pingClicked = new EventEmitter<GlobePing>();


  // ---- popup --------------------------------------------------------------
  isCoordsEditPopupOpen = false;
  editLat = 0;
  editLon = 0;
  locationSearchTerm = '';
  locationSearchResults: Array<{ type: string; name: string; lat: number; lon: number }> = [];

  // ---- WebGL --------------------------------------------------------------
  private gl!: WebGLRenderingContext;
  private prog!: WebGLProgram;
  private tex!: WebGLTexture;
  private detailTex!: WebGLTexture;
  private posBuf!: WebGLBuffer;
  private vertShader!: WebGLShader;
  private fragShader!: WebGLShader;

  // ---- rotation (row-major 3×3) -------------------------------------------
  private rot = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  private isDragging = false;
  private dragMoved = false;
  private lastX = 0;
  private lastY = 0;
  /** A finger held still on the globe drops a pin; a drag, a second finger or a
   *  lift before the clock runs out cancels it. */
  private touchLongPressTimer: ReturnType<typeof setTimeout> | null = null;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchLongPressFired = false;
  /** When a finger last lifted, so the browser's ghost click is not a tap. */
  private lastTouchEndAt = 0;

  // ---- zoom ---------------------------------------------------------------
  private camDist = 3.0;
  private camDistTarget = 3.0;
  private readonly CAM_MIN = 1.00005;
  private readonly CAM_MAX = 8.0;
  /** How long a finger must rest on the globe before it drops a pin. */
  private readonly TOUCH_LONG_PRESS_MS = 480;
  /** Finger travel that makes a touch a globe drag instead of a tap. */
  private readonly TOUCH_TAP_SLOP = 8;

  // ---- animation ----------------------------------------------------------
  private rafId = 0;
  private destroyed = false;

  // ---- story pins ---------------------------------------------------------
  private stories: Story[] = [];
  /** Every comment that says where it was written; filteredComments is what shows. */
  private locationComments: FileComment[] = [];
  filteredComments: FileComment[] = [];
  /** Text search over a post's text, its author and where it was written. */
  storyKeywordFilter = '';
  commentKeywordFilter = '';
  /** The two knobs of the comment date-range bar. */
  commentDateFilterStart = 0;
  commentDateFilterEnd = 100;
  minCommentDate: Date | null = null;
  maxCommentDate: Date | null = null;
  newsPins: NewsPin[] = [];
  filteredNewsPins: NewsPin[] = [];
  minNewsDate: Date | null = null;
  maxNewsDate: Date | null = null;
  newsDateFilterValue: number = 1;
  newsKeywordFilter = '';
  private customPings: GlobePing[] = [];
  private hoveredPin: { id: string; label: string; x: number; y: number } | null = null;
  hoveredFlightCallsign: string | null = null;
  private activePingId: string | null = null;
  private pingTourTimer: ReturnType<typeof setInterval> | null = null;
  private pingTourIndex = 0;

  // ---- flight pins ---------------------------------------------------------
  trackedFlights: TrackedFlight[] = [];
  allFlightStates: any[] = [];
  get userId(): number { return this.inputtedParentRef?.user?.id || 0; }
  activeDataTab: 'stories' | 'comments' | 'news' | 'flights' | 'users' | 'general' = 'stories';
  usersWithLocations: UserWithLocation[] = [];
  userSearchTerm: string = '';
  private flightsLoaded = false;
  private allFlightsLoaded = false;
  flightInterval: ReturnType<typeof setInterval> | null = null;
  showDataPanel = false;
  newCallsign = '';
  selectedFlight: any = null;
  showFlightDetail = false;
  selectedNewsPin: NewsPin | null = null;
  showNewsPopup = false;
  showClusterPopup = false;
  selectedClusterPings: ResolvedGlobePing[] = [];
  clusterLocationLabel = '';
  showStoryPopup = false;
  selectedStory: Story | null = null;
  showUserPopup = false;
  selectedUser: User | null = null;
  selectedUserPing: ResolvedGlobePing | null = null;
  showWikipediaPopup = false;
  selectedWikipediaData: any = null;
  wikipediaLoading = false;
  showPingDetailPopup = false;
  selectedPingDetail: GlobeUserPing | null = null;
  flightArcs: Arc[] = [];
  accordionStates: { [key: string]: boolean } = {
    news: false,
    user: false,
    story: false,
    coord: false,
    custom: false
  };
  isRefreshingFlights = false;

  // ---- coordinates display -------------------------------------------------
  coordsDisplay = '0.00°, 0.00°';
  viewExtentMeters = 0;
  viewExtentFeet = 0;
  viewScaleSegments: number[] = [];
  viewScaleSegmentMeters = 0;
  // ---- tile / texture state -----------------------------------------------
  private readonly BASE_ZOOM = 2;
  private readonly TEX_SIZE = 4096;
  private readonly TILE_SIZE = 256;
  private readonly MAX_DETAIL_RADIUS = 5;
  private readonly MAX_ATLAS_TILES = 16;
  private readonly SATELLITE_ZOOM_MAX = 19;

  private texCanvas!: HTMLCanvasElement;
  private texCtx!: CanvasRenderingContext2D;
  private detailTexCanvas!: HTMLCanvasElement;
  private detailTexCtx!: CanvasRenderingContext2D;
  private detailAtlas = {
    enabled: false,
    zoom: 0,
    originX: 0,
    originY: 0,
    cols: 1,
    rows: 1,
  };

  // Stamp of the view that the current texture was built for.
  // We only rebuild when something changes enough to matter.
  private lastBuiltZoom = -1;
  private lastBuiltLon = 999;
  private lastBuiltLat = 999;

  // The set of "z/x/y" keys that belong to the current view.
  // Tile callbacks check this before painting, so stale tiles from a
  // previous view are silently discarded even if they arrive late.
  private currentViewKeys = new Set<string>();

  // Pending tile count drives isLoading.
  private pendingTiles = 0;

  // Flag to track if base layer (zoom 2) has been painted at least once.
  private baseLayerPainted = false;


  constructor(
    private socialService: SocialService,
    private newsService: NewsService,
    private ngZone: NgZone,
    private encryptionService: EncryptionService,
    private tileCacheService: TileCacheService,
    private flightService: FlightService,
    private userService: UserService,
    private crawlerService: CrawlerService,
    private commentService: CommentService,
    private globePingService: GlobePingService,
    private fileService: FileService
  ) { }

  async ngOnInit(): Promise<void> {
    await this.loadUsersWithLocations();
    this.loadStories();
    this.loadLocationComments();
    this.loadNewsPins();
    this.loadFlights();
    this.loadAllFlights();
    this.loadUserPings();
    this.filterCoordinates();
    if (this.userId) {
      this.centerCurrentLocation();
    }
  }

  centerCurrentLocation() {
    const userWithLocation = this.usersWithLocations.find(u => u.user.id === this.userId);
    console.log("Rotating to user location:", userWithLocation);
    if (userWithLocation && userWithLocation.city && userWithLocation.country) {
      const coords = this.lookupCityCoords(userWithLocation.city, userWithLocation.country);
      if (coords) {
        console.log("Found user coords:", coords);
        this.rotateToLocation(coords[0], coords[1]);
      }
    }
  }

  ngAfterViewInit(): void {
    this.initWebGL();
    this.buildTexCanvas();
    this.loadBaseTiles();
    this.bindMouseEvents();
    this.bindTouchEvents();
    this.ngZone.runOutsideAngular(() => this.loop());
    this.viewReady = true;
    this.applyPendingFocus();
  }

  /** Centres on the place a post named, once the globe can be moved. */
  private applyPendingFocus(): void {
    const focus = this.pendingFocus;
    if (!focus) return;
    this.pendingFocus = null;
    this.focusPing({
      id: `focus:${focus.lat},${focus.lon}`,
      lat: focus.lat,
      lon: focus.lon,
      label: focus.label || `${focus.lat.toFixed(2)}°, ${focus.lon.toFixed(2)}°`,
      zoom: 82,
      source: 'custom',
      data: { type: 'custom' },
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clearTouchLongPress();
    this.stopPingTour();
    this.stopPingFeed();
    if (this.tomTomTrafficTileRefreshTimer) clearTimeout(this.tomTomTrafficTileRefreshTimer);
    if (this.tomTomTrafficTileRetryTimer) clearTimeout(this.tomTomTrafficTileRetryTimer);
    for (const tile of this.tomTomTrafficTiles.values()) tile.bitmap.close();
    this.tomTomTrafficTileRefreshGeneration++;
    this.tomTomRequestStamp++;
    this.tomTomReverseRequestStamp++;
    this.tomTomFlowRequestStamp++;
    cancelAnimationFrame(this.rafId);
    this.destroyWebGL();
  }

  private destroyWebGL(): void {
    const gl = this.gl;
    if (!gl) return;
    gl.deleteTexture(this.tex);
    gl.deleteTexture(this.detailTex);
    gl.deleteProgram(this.prog);
    gl.deleteShader(this.vertShader);
    gl.deleteShader(this.fragShader);
    gl.deleteBuffer(this.posBuf);
    if (this.flightInterval) {
      clearInterval(this.flightInterval);
      this.flightInterval = null;
    }
  }

  onZoomSlider(event: Event): void {
    const val = +(event.target as HTMLInputElement).value;
    this.zoomSliderValue = val;
    this.camDistTarget = this.zoomSliderToCamDist(val);
  }

  async loadFlights(): Promise<void> {
    try {
      this.isRefreshingFlights = true;
      this.trackedFlights = await this.flightService.getTrackedFlights(this.userId);
      this.flightsLoaded = true;
      await this.loadAllFlights();
      if (!this.flightInterval) {
        this.flightInterval = setInterval(async () => {
          this.trackedFlights = await this.flightService.updateFlightPositions(this.trackedFlights);
          await this.loadAllFlights();
        }, 15000);
      }
    } catch (error) {
      console.error('Failed to load flights:', error);
    } finally {
      this.isRefreshingFlights = false;
    }
  }

  async loadAllFlights(): Promise<void> {
    try {
      const callsigns = this.trackedFlights?.map(f => f.callsign).filter(Boolean) || [];
      const states = callsigns.length ? await this.flightService.getStates(callsigns) : [];
      this.allFlightStates = states || [];
      this.allFlightsLoaded = true;
    } catch (error) {
      console.error('Failed to load all flight states:', error);
    }
  }

  toggleFlightTracking(): void {
    if (this.flightInterval) {
      clearInterval(this.flightInterval);
      this.flightInterval = null;
    } else {
      this.loadFlights();
    }
  }

  async addFlight(): Promise<void> {
    const cs = this.newCallsign.trim().toUpperCase();
    if (!cs) { alert("Please enter a flight callsign."); return; }
    if (this.trackedFlights.some(f => f.callsign?.toUpperCase() === cs)) {
      alert('Flight already being tracked.');
      return;
    }

    this.inputtedParentRef.startLoading();
    let resolvedCs = cs;
    try {
      const res = await fetch(`/flight/lookup?query=${encodeURIComponent(cs)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.found && data.callsign) {
          resolvedCs = data.callsign;
        }
      }
    } catch { }

    let lat: number | undefined;
    let lon: number | undefined;
    let altitude: number | undefined;
    let heading: number | undefined;
    let velocity: number | undefined;

    for (const state of this.allFlightStates) {
      const scs = state[1]?.trim().toUpperCase();
      if (scs === resolvedCs) {
        lat = state[6];
        lon = state[5];
        altitude = state[7];
        heading = state[10];
        velocity = state[9];
        break;
      }
    }

    const flight: TrackedFlight = {
      id: `flight_${Date.now()}`,
      callsign: resolvedCs,
      label: cs,
      lat,
      lon,
      altitude,
      heading,
      velocity,
      enabled: true,
    };

    const dbId = await this.flightService.addTrackedFlight(this.userId, resolvedCs);
    if (dbId) flight.id = dbId;

    this.trackedFlights = [...this.trackedFlights, flight];
    this.newCallsign = '';

    if (!this.flightInterval) {
      await this.loadFlights();
    } else {
      await this.loadAllFlights();
    }

    if (lat === undefined || lon === undefined) {
      for (const state of this.allFlightStates) {
        const scs = state[1]?.trim().toUpperCase();
        if (scs === resolvedCs) {
          lat = state[6];
          lon = state[5];
          altitude = state[7];
          heading = state[10];
          velocity = state[9];
          break;
        }
      }
      if (lat !== undefined && lon !== undefined) {
        this.trackedFlights = this.trackedFlights.map(f =>
          f.id === flight.id ? { ...f, lat, lon, altitude, heading, velocity } : f
        );
      }
    }

    if (lat !== undefined && lon !== undefined) {
      this.focusPing({
        id: `flight:${cs}`,
        lat,
        lon,
        label: cs,
        zoom: 0,
        source: 'custom',
        data: { type: 'flight', callsign: cs },
      });
    }
    this.inputtedParentRef.showNotification(`Flight ${resolvedCs} added to tracking list.`);
    this.inputtedParentRef.stopLoading();
  }

  async removeFlight(id: string): Promise<void> {
    this.inputtedParentRef.startLoading(); 
    this.trackedFlights = this.trackedFlights.filter(f => f.id !== id);
    await this.flightService.deleteTrackedFlight(Number(id), this.userId);
    this.inputtedParentRef.stopLoading();
  }

  async toggleFlight(id: string): Promise<void> {
    const flight = this.trackedFlights.find(f => f.id === id);
    if (flight) {
      flight.enabled = !flight.enabled;
      await this.flightService.updateTrackedFlight(Number(id), this.userId, flight.enabled);
    }
  }

  onFlightClick(ping: ResolvedGlobePing): void {
    const flightData = ping.data as any;
    const callsign = flightData?.callsign;
    const tracked = this.trackedFlights.find(f =>
      f.enabled && f.callsign.trim().toUpperCase() === callsign?.toUpperCase()
    );

    this.selectedFlight = {
      ...(tracked || {}),
      callsign: flightData?.callsign || ping.label,
      lat: ping.lat,
      lon: ping.lon,
      altitude: flightData?.altitude,
      heading: flightData?.heading,
      velocity: flightData?.velocity,
      registration: flightData?.registration,
      aircraftType: flightData?.aircraftType,
      typeDescription: flightData?.typeDescription,
      owner: flightData?.owner,
      hex: flightData?.hex,
      onGround: flightData?.onGround,
      timePosition: flightData?.timePosition,
      lastContact: flightData?.lastContact,
      isTracked: !!tracked,
    };

    this.flightArcs = [];
    if (tracked?.originLat != null && tracked?.originLon != null &&
      tracked?.destLat != null && tracked?.destLon != null) {
      this.flightArcs.push({
        from: { lat: tracked.originLat, lon: tracked.originLon },
        to: { lat: tracked.destLat, lon: tracked.destLon },
        color: '#00ddff',
      });
    }

    this.showFlightDetail = true;
    this.showDataPanel = false;
    this.focusPing(ping);

    this.loadFlightSchedule(flightData?.callsign || ping.label);
  }

  focusTrackedFlight(flight: TrackedFlight): void {
    this.selectedFlight = flight;
    this.flightArcs = [];
    if (flight.originLat != null && flight.originLon != null &&
      flight.destLat != null && flight.destLon != null) {
      this.flightArcs.push({
        from: { lat: flight.originLat, lon: flight.originLon },
        to: { lat: flight.destLat, lon: flight.destLon },
        color: '#00ddff',
      });
    }
    this.showFlightDetail = true;
    this.showDataPanel = false;
    this.loadFlightSchedule(flight.callsign);

    const lat = flight.lat;
    const lon = flight.lon;
    if (lat != null && lon != null) {
      this.focusPing({
        id: `flight:${flight.callsign}`,
        lat,
        lon,
        label: flight.callsign,
        zoom: 0,
        source: 'custom',
        data: { type: 'flight', callsign: flight.callsign },
      });
    }
  }

  async loadFlightSchedule(callsign: string): Promise<void> {
    try {
      const res = await fetch(`/flight/schedule?callsign=${encodeURIComponent(callsign)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.found && data.schedule) {
          const schedule = Array.isArray(data.schedule) ? data.schedule : [];
          if (this.selectedFlight) (this.selectedFlight as any).schedule = schedule;
          this.applyScheduleToFlight(callsign, schedule);
        }
      }
    } catch { }
  }

  /**
   * Use the full schedule of the current aircraft to figure out where it came
   * from and where it is going, then draw real great-circle arcs between the
   * aircraft and those airports (replaces the tiny heading stub).
   */
  private applyScheduleToFlight(callsign: string, schedule: any[]): void {
    const leg = this.pickCurrentFlightLeg(callsign, schedule);
    if (!leg || !this.selectedFlight) return;

    const depCode = leg.departure?.iata || leg.departure?.icao;
    const arrCode = leg.arrival?.iata || leg.arrival?.icao;
    if (!depCode || !arrCode) return;

    const dep = this.flightService.getAirportCoords(depCode);
    const arr = this.flightService.getAirportCoords(arrCode);
    const planeLat = this.selectedFlight.lat;
    const planeLon = this.selectedFlight.lon;

    if (this.selectedFlight) {
      this.selectedFlight.origin = dep?.name || leg.departure?.airport || depCode;
      this.selectedFlight.destination = arr?.name || leg.arrival?.airport || arrCode;
    }

    // Full arcs: origin -> aircraft -> destination. Only draw what we can resolve.
    const arcs: Arc[] = [];
    if (dep && planeLat != null && planeLon != null) {
      arcs.push({
        from: { lat: dep.lat, lon: dep.lon },
        to: { lat: planeLat, lon: planeLon },
        color: '#00ddff',
      });
    }
    if (arr && planeLat != null && planeLon != null) {
      arcs.push({
        from: { lat: planeLat, lon: planeLon },
        to: { lat: arr.lat, lon: arr.lon },
        color: '#ff9f43',
      });
    }
    if (arcs.length) this.flightArcs = arcs;
  }

  /**
   * Pick the schedule entry that matches the current flight number and is the
   * live/current leg (prefer 'active', then the one whose departure/arrival
   * times bracket now, then the next scheduled departure).
   */
  private pickCurrentFlightLeg(callsign: string, schedule: any[]): any | null {
    if (!schedule?.length) return null;
    const cs = (callsign || '').toUpperCase().replace(/\s+/g, '');
    const csNum = cs.replace(/\D/g, '');
    const now = Date.now();

    const toMs = (v: any): number => {
      if (!v) return NaN;
      const t = typeof v === 'number' ? v * 1000 : Date.parse(v);
      return isNaN(t) ? NaN : t;
    };

    let best: any = null;
    let bestScore = -Infinity;

    for (const s of schedule) {
      const fiata = (s.flight?.iata || '').toUpperCase();
      const ficao = (s.flight?.icao || '').toUpperCase();
      const fnum = String(s.flight?.number || '').toUpperCase();

      // Match the callsign against the flight's iata / icao / number.
      const exactMatch = ficao === cs || fiata === cs || fnum === csNum;
      const looseMatch = !exactMatch && ((fiata && cs.includes(fiata)) || (ficao && cs.includes(ficao)));
      if (!exactMatch && !looseMatch) continue;

      const status = (s.flight_status || '').toLowerCase();
      const depT = toMs(s.departure?.scheduled);
      const arrT = toMs(s.arrival?.scheduled);
      const inWindow = !isNaN(depT) && !isNaN(arrT) && depT <= now && now <= arrT;
      const future = !isNaN(depT) && depT > now;

      let score = exactMatch ? 100 : 40;
      if (status === 'active' || status === 'en-route' || status === 'en_route') score += 1000;
      else if (status === 'landed' || status === 'arrived') score -= 800;
      else if (status === 'cancelled') score -= 2000;
      if (inWindow) score += 500;
      else if (future) score += 100 - Math.min(90, (depT - now) / 3600000);
      else if (!isNaN(depT)) score -= 300;

      if (score > bestScore) { bestScore = score; best = s; }
    }

    // Fallback: first entry that has both a departure and arrival airport.
    if (!best) {
      best = schedule.find(s => (s.departure?.iata || s.departure?.icao) && (s.arrival?.iata || s.arrival?.icao)) || null;
    }
    return best;
  }

  /**
   * Human label for an IANA timezone from the flight schedule, e.g.
   * "America/New_York" -> "America/New_York (EST)". Falls back to the raw
   * string when Intl can't resolve it (or it's an empty value).
   */
  formatTz(tz?: string): string {
    if (!tz) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date());
      const abbr = parts.find(p => p.type === 'timeZoneName')?.value;
      if (!abbr || abbr === tz) return tz;
      return `${tz} (${abbr})`;
    } catch {
      return tz;
    }
  }

  /**
   * Format a flight schedule timestamp in the airport's local timezone when one
   * is available (aviationstack reports times in UTC), so the time shown matches
   * the timezone label next to it. Falls back to the browser's local time.
   */
  formatInTz(value: any, tz?: string): string {
    if (!value) return '';
    const t = typeof value === 'number' ? value * 1000 : Date.parse(value);
    if (isNaN(t)) return String(value);
    if (tz) {
      try {
        const local = new Intl.DateTimeFormat('en-US', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(new Date(t));
        const abbr = this.formatTz(tz);
        return abbr ? `${local} ${abbr}` : local;
      } catch { /* fall through to browser-local */ }
    }
    return new Date(t).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' });
  }

  closeFlightDetail(): void {
    this.showFlightDetail = false;
    this.selectedFlight = null;
  }

  closeNewsPopup(): void {
    this.showNewsPopup = false;
    this.selectedNewsPin = null;
  }

  openNewsArticleInNewTab(): void {
    if (this.selectedNewsPin?.articleUrl) {
      window.open(this.selectedNewsPin.articleUrl, '_blank');
    }
  }

  closeStoryPopup(): void {
    this.showStoryPopup = false;
    this.selectedStory = null;
  }

  /**
   * Permalink for the story popped open from a globe pin. Stories posted on a
   * profile live under /User/{profileUserId}/{storyId}; everything else is on
   * the main social board. Returns null when the story has no id yet, so the
   * template can fall back to the generic Social link.
   */
  get selectedStoryUrl(): string | null {
    const id = this.selectedStory?.id;
    if (!id) return null;
    const profileUserId = this.selectedStory?.profileUserId;
    return profileUserId
      ? `${window.location.origin}/User/${profileUserId}/${id}`
      : `${window.location.origin}/Social/${id}`;
  }

  openStoryInSocial(): void {
    window.open(this.selectedStoryUrl ?? `${window.location.origin}/Social`, '_blank');
  }

  closeClusterPopup(): void {
    this.showClusterPopup = false;
    this.selectedClusterPings = [];
    this.clusterLocationLabel = '';
  }

  onClusterPingClick(ping: ResolvedGlobePing): void {
    if (ping.source === 'news' && ping.newsPin) {
      this.selectedNewsPin = ping.newsPin;
      this.showNewsPopup = true;
      this.showClusterPopup = false;
      return;
    }
    if (ping.source === 'story' && ping.story) {
      this.selectedStory = ping.story;
      this.showStoryPopup = true;
      this.showClusterPopup = false;
      this.focusPing(ping);
      return;
    }
    if (ping.source === 'user' && ping.user) {
      this.selectedUser = ping.user;
      this.selectedUserPing = ping;
      this.showUserPopup = true;
      this.showClusterPopup = false;
      return;
    }
    if (ping.source === 'custom') {
      const pingData = ping.data as any;
      if (pingData && ['city', 'town', 'country'].includes(pingData.type)) {
        this.fetchWikipedia(pingData.name, ping);
        this.showClusterPopup = false;
        return;
      }
    }
    this.focusPing(ping);
    this.closeClusterPopup();
  }

  closeUserPopup(): void {
    this.showUserPopup = false;
    this.selectedUser = null;
  }

  openUserProfile(user: User): void {
    if (user.id) {
      window.open(`https://bughosted.com/User/${user.id}`, '_blank');
    }
  }

  async fetchWikipedia(keyword: string, ping?: ResolvedGlobePing): Promise<void> {
    this.wikipediaLoading = true;
    this.showWikipediaPopup = true;
    try {
      const result = await this.crawlerService.wikipediaLookup(keyword);
      this.selectedWikipediaData = result;
      if (ping) this.focusPing(ping);
    } catch {
      this.selectedWikipediaData = null;
    } finally {
      this.wikipediaLoading = false;
    }
  }

  closeWikipediaPopup(): void {
    this.showWikipediaPopup = false;
    this.selectedWikipediaData = null;
  }

  openWikipediaInNewTab(): void {
    if (this.selectedWikipediaData?.url) {
      window.open(this.selectedWikipediaData.url, '_blank');
    }
  }

  getClusterPingsBySource(source: string): ResolvedGlobePing[] {
    return this.selectedClusterPings.filter(ping => ping.source === source);
  }

  getClusterCoordPings(): ResolvedGlobePing[] {
    return this.selectedClusterPings.filter(ping => {
      if (ping.source !== 'custom') return false;
      const d = ping.data as any;
      return d && ['city', 'town', 'country', 'ocean', 'lake'].includes(d.type);
    });
  }

  toggleAccordion(source: string): void {
    this.accordionStates[source] = !this.accordionStates[source];
  }

  private async loadStories(): Promise<void> {
    try {
      const resp = await this.socialService.getStories(
        undefined, undefined, undefined, undefined, undefined, 1, 100
      );
      if (resp?.stories) {
        this.stories = resp.stories.filter(s => !!s.country || !!s.city);
        for (const story of this.stories) {
          if (story.date && !(story.date instanceof Date)) {
            story.date = new Date(story.date);
          }
          if (story.storyText && story.user?.id) {
            try {
              story.storyText = this.encryptionService.decryptContent(
                story.storyText, String(story.user.id)
              );
            } catch { /* keep encrypted */ }
          }
        }
        const dates = this.stories
          .map(s => s.date).filter((d): d is Date => !!d)
          .sort((a, b) => a.getTime() - b.getTime());
        if (dates.length) {
          this.minDate = dates[0];
          this.maxDate = dates[dates.length - 1];
        }
        this.applyDateFilter();
      }
    } catch { /* non-fatal */ }
  }

  private async loadLocationComments(): Promise<void> {
    try {
      const comments = await this.commentService.getComments({ userId: this.userId, pageSize: 100 });
      this.locationComments = (Array.isArray(comments) ? comments : comments?.comments ?? [])
        .map((comment: any) => {
          const value = comment as FileComment;
          value.date = value.date ? new Date(value.date) : undefined;
          if (value.commentText && value.user?.id && !value.decrypted) {
            try {
              value.commentText = this.encryptionService.decryptContent(
                value.commentText, String(value.user.id)
              );
              value.decrypted = true;
            } catch { /* keep encrypted text when decryption is unavailable */ }
          }
          return value;
        })
        .filter((comment: FileComment) => !!comment.city || !!comment.country);
      const dates = this.locationComments
        .map(comment => comment.date)
        .filter((date): date is Date => !!date)
        .sort((a, b) => a.getTime() - b.getTime());
      if (dates.length) {
        this.minCommentDate = dates[0];
        this.maxCommentDate = dates[dates.length - 1];
      }
      this.applyCommentFilter();
    } catch { /* non-fatal */ }
  }

  private async loadNewsPins(): Promise<void> {
    try {
      this.newsPins = await this.newsService.getNewsPins();
      const dates = this.newsPins.map(p => p.createdAt).filter((d): d is Date => !!d)
        .sort((a, b) => a.getTime() - b.getTime());
      if (dates.length) {
        this.minNewsDate = dates[0];
        this.maxNewsDate = dates[dates.length - 1];
        this.newsDateFilterValue = 1;
      }
      this.applyNewsDateFilter();
    } catch { /* non-fatal */ }
  }

  private async loadUsersWithLocations(): Promise<void> {
    try {
      this.usersWithLocations = await this.userService.getUsersWithLocations();
      this.resolveUserLocations();
    } catch { /* non-fatal */ }
  }

  // =========================================================================
  // Custom pings — user-placed, shared with everyone
  // =========================================================================

  private async loadUserPings(): Promise<void> {
    try {
      this.userPings = await this.globePingService.getAll();
    } catch { /* non-fatal */ }
  }

  // ---- live ping feed (data panel) ----
  private pingFeedTimer: any = null;
  private pingFeedCount = 0;

  /** Refreshes the ping list on a 30 s loop while the data panel is open, so
   *  other users' new pings appear in the live feed without a manual refresh. */
  startPingFeed(): void {
    this.stopPingFeed();
    this.pingFeedCount = this.userPings.length;
    this.pingFeedTimer = setInterval(async () => {
      try {
        const fresh = await this.globePingService.getAll();
        if (fresh.length !== this.pingFeedCount) {
          this.pingFeedCount = fresh.length;
          this.userPings = fresh;
        }
      } catch { /* non-fatal */ }
    }, 30000);
  }

  stopPingFeed(): void {
    if (this.pingFeedTimer) {
      clearInterval(this.pingFeedTimer);
      this.pingFeedTimer = null;
    }
  }

  /** Recent pings, newest first, capped for the data-panel feed. */
  get recentPings(): GlobeUserPing[] {
    return this.userPings.slice(0, 25);
  }

  /** Flies the globe to a ping and opens its detail popup. */
  goToPing(ping: GlobeUserPing): void {
    this.selectedPingDetail = ping;
    this.showPingDetailPopup = false; // reset so (re)opening replays focus
    this.focusPing({
      id: `gping:${ping.id}`,
      lat: ping.lat,
      lon: ping.lon,
      label: ping.label || ping.username || 'Ping',
      zoom: 75,
      source: 'custom',
      data: { type: 'gping', ping },
    });
    this.showPingDetailPopup = true;
  }

  /** Time-ago label for feed entries. */
  pingAge(ping: GlobeUserPing): string {
    if (!ping.createdUtc) return '';
    const t = new Date(ping.createdUtc + (ping.createdUtc.endsWith('Z') ? '' : 'Z')).getTime();
    if (isNaN(t)) return '';
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  }

  /** Screen pixel → globe lat/lon. Exact inverse of projectPin: rebuild the
   *  camera ray through the clicked pixel, intersect with the unit sphere,
   *  unrotate the surface point by Rᵀ, convert to lat/lon. Returns null when
   *  the ray misses the globe (sky). */
  private screenToLatLon(px: number, py: number): { lat: number; lon: number } | null {
    const canvas = this.globeCanvasRef.nativeElement;
    const w = canvas.width, h = canvas.height;
    const fov = 35 * Math.PI / 180;
    const f = 1.0 / Math.tan(fov / 2);
    const asp = w / h;
    // Eye-plane coordinates of the clicked pixel (camera space, z = 0 plane),
    // matching projectPin's viewport transform exactly.
    const ndcX = (px / w) * 2 - 1;                    // -1..1 left→right
    const ndcY = 1 - (py / h) * 2;                    // -1..1 bottom→top
    const ex = ndcX * asp / f;
    const ey = ndcY / f;
    // Camera sits at (0, 0, camDist) looking down -z; ray C + t·D with D = (ex, ey, -1).
    const camDist = this.camDist;
    const a = ex * ex + ey * ey + 1;
    const disc = camDist * camDist - a * (camDist * camDist - 1);
    if (disc < 0) return null;                        // ray misses the sphere
    // Near intersection (smaller t root of |C + tD|² = 1).
    const t = (camDist - Math.sqrt(disc)) / a;
    const cx = t * ex;
    const cy = t * ey;
    const cz = camDist - t;
    // Unrotate camera-space surface point into world space (Rᵀ · p).
    const R = this.rot;
    const wx = R[0] * cx + R[3] * cy + R[6] * cz;
    const wy = R[1] * cx + R[4] * cy + R[7] * cz;
    const wz = R[2] * cx + R[5] * cy + R[8] * cz;
    const lat = Math.asin(Math.max(-1, Math.min(1, wy))) * 180 / Math.PI;
    const lon = Math.atan2(wx, wz) * 180 / Math.PI;
    return { lat, lon };
  }

  /** True when the caller may remove this ping. */
  canDeletePing(ping: GlobeUserPing): boolean {
    return !!this.userId && ping.userId === this.userId;
  }

  // ---- ping save prompt (small popup panel) ----
  showPingSavePrompt = false;
  pendingPingLat = 0;
  pendingPingLon = 0;
  pendingPingLabel = '';
  pendingPingNote = '';
  isSavingPing = false;

  /** Opens the label prompt for a new ping at the tapped location. */
  promptPingSave(lat: number, lon: number): void {
    if (!this.userId) {
      this.inputtedParentRef?.showNotification('Log in to drop custom pings.');
      return;
    }
    this.pendingPingLat = lat;
    this.pendingPingLon = lon;
    this.pendingPingLabel = '';
    this.pendingPingNote = '';
    this.pendingPingPhotoFileId = undefined;
    this.showPingSavePrompt = true;
  }

  /** Reverse-geocoded place for the point being pinned — the same "Selected
   *  location" data the data panel shows on its TomTom tab. */
  get pendingPingLocation(): { label: string; lat: number; lon: number } | null {
    const loc = this.tomTomLocation;
    if (!loc) return null;
    const sameSpot = Math.abs(loc.lat - this.pendingPingLat) < 1e-6 && Math.abs(loc.lon - this.pendingPingLon) < 1e-6;
    return sameSpot ? loc : null;
  }

  cancelPingSave(): void {
    this.showPingSavePrompt = false;
    this.pendingPingLabel = '';
    this.pendingPingNote = '';
    this.pendingPingPhotoFileId = undefined;
  }

  confirmPingSave(): void {
    if (this.isSavingPing) return;
    this.isSavingPing = true;
    void this.savePingAt(this.pendingPingLat, this.pendingPingLon, this.pendingPingLabel, this.pendingPingNote)
      .finally(() => {
        this.isSavingPing = false;
        this.showPingSavePrompt = false;
      });
  }

  /** Creates a ping at the clicked location. Empty label → derived from the
   *  nearest known place, or coordinates. A photo picked in the create flow
   *  attaches right after the ping exists. */
  async savePingAt(lat: number, lon: number, label?: string, note?: string): Promise<void> {
    if (!this.userId) {
      this.inputtedParentRef?.showNotification('Log in to drop custom pings.');
      return;
    }
    const token = await this.inputtedParentRef?.getSessionToken();
    const finalLabel = (label ?? '').trim() || this.nearestPlaceLabel(lat, lon);
    const created = await this.globePingService.create(this.userId, lat, lon, finalLabel, token, note);
    if (created) {
      if (this.pendingPingPhotoFileId) {
        const ok = await this.globePingService.update(created.id, this.userId, { photoFileId: this.pendingPingPhotoFileId }, token);
        if (ok) created.photoFileId = this.pendingPingPhotoFileId;
        this.pendingPingPhotoFileId = undefined;
      }
      this.userPings = [created, ...this.userPings];
      this.inputtedParentRef?.showNotification(`Ping saved at ${lat.toFixed(2)}°, ${lon.toFixed(2)}°.`);
    } else {
      this.inputtedParentRef?.showNotification('Could not save the ping.');
    }
  }

  async deleteUserPing(ping: GlobeUserPing): Promise<void> {
    if (!this.canDeletePing(ping)) return;
    const ok = await this.globePingService.remove(ping.id, this.userId);
    if (ok) {
      this.userPings = this.userPings.filter(p => p.id !== ping.id);
      this.showPingDetailPopup = false;
      this.inputtedParentRef?.showNotification('Ping removed.');
    } else {
      this.inputtedParentRef?.showNotification('Could not remove the ping.');
    }
  }

  // ---- ping notes & photos ----
  pingNoteDraft = '';
  pingPhotoInput?: HTMLInputElement;
  isUploadingPingPhoto = false;
  /** id of a photo uploaded during the current create flow (not yet attached). */
  pendingPingPhotoFileId?: number;

  /** Begin editing a ping's note (owners only) — prefilled from current note. */
  startPingNoteEdit(ping: GlobeUserPing): void {
    if (!this.canDeletePing(ping)) return;
    this.pingNoteDraft = ping.note || '';
    this.editingPingId = ping.id;
  }

  private editingPingId?: number;

  cancelPingNoteEdit(): void {
    this.editingPingId = undefined;
    this.pingNoteDraft = '';
  }

  isEditingPing(ping: GlobeUserPing): boolean {
    return this.editingPingId === ping.id;
  }

  /** Saves the note draft onto the ping (server owner-checked). */
  async savePingNote(ping: GlobeUserPing): Promise<void> {
    if (!this.canDeletePing(ping)) return;
    const token = await this.inputtedParentRef?.getSessionToken();
    const ok = await this.globePingService.update(ping.id, this.userId, { note: this.pingNoteDraft.trim() }, token);
    if (ok) {
      ping.note = this.pingNoteDraft.trim() || null;
      this.editingPingId = undefined;
      this.inputtedParentRef?.showNotification('Ping note saved.');
    } else {
      this.inputtedParentRef?.showNotification('Could not save the note.');
    }
  }

  /** Opens the file picker for a ping photo (create flow or existing ping). */
  pickPingPhoto(ping?: GlobeUserPing): void {
    if (ping && !this.canDeletePing(ping)) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void this.uploadPingPhoto(file, ping);
    };
    input.click();
  }

  /** Uploads via the standard file API into GlobePings/, then attaches the
   *  returned file id to the ping (immediately, or in the create flow). */
  private async uploadPingPhoto(file: File, ping?: GlobeUserPing): Promise<void> {
    if (!this.userId) return;
    const token = await this.inputtedParentRef?.getSessionToken();
    if (!token) return;
    this.isUploadingPingPhoto = true;
    try {
      const formData = new FormData();
      formData.append('files', file);
      let photoFileId: number | null = null;
      await new Promise<void>((resolve) => {
        this.fileService.uploadFileWithProgress(formData, 'GlobePings/', false, this.userId, false, token)
          .subscribe({
            next: async (event: any) => {
              if (event.type === 4 /* HttpEventType.Response */) {
                try {
                  const parsed = JSON.parse(event.body) as Array<{ id: number }>;
                  photoFileId = parsed?.[0]?.id ?? null;
                } catch { photoFileId = null; }
                resolve();
              }
            },
            error: () => resolve(),
          });
      });
      if (!photoFileId) {
        this.inputtedParentRef?.showNotification('Photo upload failed.');
        return;
      }
      if (ping) {
        const ok = await this.globePingService.update(ping.id, this.userId, { photoFileId }, token);
        if (ok) {
          ping.photoFileId = photoFileId;
          this.inputtedParentRef?.showNotification('Photo attached.');
        } else {
          this.inputtedParentRef?.showNotification('Could not attach the photo.');
        }
      } else {
        this.pendingPingPhotoFileId = photoFileId;
        this.inputtedParentRef?.showNotification('Photo ready — it will attach when you save the ping.');
      }
    } finally {
      this.isUploadingPingPhoto = false;
    }
  }

  /** Asset URL for a ping's attached photo (server-built). */
  pingPhotoUrl(ping: GlobeUserPing): string | null {
    return ping.photoUrl ?? null;
  }

  /** Human-readable label for a ping: nearest city/town/country name, else
   *  formatted coordinates. */
  private nearestPlaceLabel(lat: number, lon: number): string {
    let best: { name: string; dist: number } | null = null;
    const consider = (name: string, la: number, lo: number) => {
      const d = (la - lat) * (la - lat) + (lo - lon) * (lo - lon);
      if (!best || d < best.dist) best = { name, dist: d };
    };
    for (const [city, coords] of Object.entries(CITY_COORDS)) consider(city, coords[0], coords[1]);
    for (const [town, coords] of Object.entries(TOWN_COORDS)) consider(town, coords[0], coords[1]);
    for (const [country, coords] of Object.entries(COUNTRY_COORDS)) consider(country, coords[0], coords[1]);
    const bestMatch = best as { name: string; dist: number } | null;
    // Only trust the nearest place when it is genuinely close (~50km crude).
    if (bestMatch && bestMatch.dist < 0.25) return bestMatch.name;
    return `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
  }

  private resolveUserLocations(): void {
    for (const user of this.usersWithLocations) {
      const result = this.findBestLocationMatch(user.city, user.country);
      if (result) {
        user.city = result.city;
        user.country = result.country;
      }
    }
  }

  private findBestLocationMatch(city?: string, country?: string): { city: string; country: string } | null {
    const tc = city?.trim();
    const tco = country?.trim();
    if (!tc && !tco) return null;

    // Try matching against CITY_COORDS first
    const coords = this.lookupCityCoords(tc, tco);
    if (coords) {
      // Find which key matched to get the canonical name
      const matchedKey = this.findMatchingCityKey(tc, tco);
      if (matchedKey) {
        const parts = matchedKey.split(',').map(p => p.trim()).filter(Boolean);
        const matchedCity = this.titleCase(parts[0]);
        // Extract country from the matched key
        let matchedCountry = '';
        for (let i = 1; i < parts.length; i++) {
          const p = parts[i];
          const dashParts = p.split('-').map(x => x.trim()).filter(Boolean);
          for (const dp of dashParts) {
            if (this.lookupCoords(COUNTRY_COORDS, dp)) {
              matchedCountry = this.titleCase(dp);
              break;
            }
          }
          if (matchedCountry) break;
        }
        if (matchedCountry) return { city: matchedCity, country: matchedCountry };
        // Fallback to the last part if no country match
        return { city: matchedCity, country: this.titleCase(parts[parts.length - 1]) };
      }
      // If we can't find the key but have coordinates, just title-case what we have
      if (tc) {
        // Try to extract just the city name before any comma
        const cityPart = tc.split(',')[0]?.trim();
        return { city: this.titleCase(cityPart || tc), country: tco ? this.titleCase(tco) : '' };
      }
    }

    // Try matching against COUNTRY_COORDS
    const countryMatch = tco ? this.lookupCoords(COUNTRY_COORDS, tco) : null;
    if (countryMatch && tco) {
      // Find the exact key match
      const key = Object.keys(COUNTRY_COORDS).find(k =>
        this.normalizeName(k) === this.normalizeName(tco)
      );
      return { city: tc ? this.titleCase(tc.split(',')[0]?.trim() || tc) : '', country: this.titleCase(key || tco) };
    }

    return null;
  }

  private findMatchingCityKey(city?: string, country?: string): string | null {
    if (!city) return null;
    const tc = city.trim(), tco = country?.trim();
    const part = tc.split(',')[0]?.trim();
    const candidates = [
      tco ? `${tc}, ${tco}` : '', tc,
      part && tco ? `${part}, ${tco}` : '', part || '',
    ].filter(Boolean);

    const nCandidates = candidates.map(c => this.normalizeName(c));

    for (const [key, nKey] of Object.entries(this.CITY_COORDS_KEYS_CACHE || this.buildCityKeysCache())) {
      for (const nc of nCandidates) {
        if (nKey === nc) return key;
      }
    }

    // Substring matching: check if the normalized city name is a prefix of any key
    const nSearch = this.normalizeName(part || tc);
    for (const [key, nKey] of Object.entries(this.CITY_COORDS_KEYS_CACHE || this.buildCityKeysCache())) {
      // Check if search term is a substring of the key (matching start of the city part)
      const keyCityPart = nKey.split(',')[0]?.trim();
      if (keyCityPart && keyCityPart.startsWith(nSearch)) return key;
      if (nKey.includes(nSearch)) {
        // If country is provided, prefer keys that also contain the country
        if (tco && nKey.includes(this.normalizeName(tco))) return key;
        if (!tco) return key;
      }
    }

    return null;
  }

  private CITY_COORDS_KEYS_CACHE: Record<string, string> | null = null;

  private buildCityKeysCache(): Record<string, string> {
    this.CITY_COORDS_KEYS_CACHE = {};
    for (const key of Object.keys(CITY_COORDS)) {
      this.CITY_COORDS_KEYS_CACHE[key] = this.normalizeName(key);
    }
    return this.CITY_COORDS_KEYS_CACHE;
  }

  /**
   * The span a two-knob date filter currently covers, read as percentages of
   * the timeline between the oldest and newest post. Null means "all time":
   * nothing to filter against yet, or a single-day timeline.
   */
  private dateWindow(minDate: Date | null, maxDate: Date | null, startPercent: number, endPercent: number)
    : { from: Date; to: Date } | null {
    if (!minDate || !maxDate) return null;
    const span = maxDate.getTime() - minDate.getTime();
    if (span <= 0) return null;
    const low = Math.max(0, Math.min(startPercent, endPercent));
    const high = Math.min(100, Math.max(startPercent, endPercent));
    return {
      from: new Date(minDate.getTime() + span * (low / 100)),
      to: new Date(minDate.getTime() + span * (high / 100)),
    };
  }

  /** Reads one knob and keeps the two from crossing over each other. */
  private readDateKnob(event: Event, knob: "start" | "end", start: number, end: number)
    : { start: number; end: number } {
    const input = event.target as HTMLInputElement;
    const value = parseInt(input.value, 10);
    if (!Number.isFinite(value)) return { start, end };
    const nextStart = knob === "start" ? Math.min(value, end) : start;
    const nextEnd = knob === "end" ? Math.max(value, start) : end;
    // The knob that tried to cross is put back, so the two can meet but not swap.
    input.value = String(knob === "start" ? nextStart : nextEnd);
    return { start: nextStart, end: nextEnd };
  }

  get dateFilterLabel(): string {
    const window = this.dateWindow(this.minDate, this.maxDate, this.dateFilterStart, this.dateFilterEnd);
    if (!window) return 'All time';
    return `${window.from.toLocaleDateString()} - ${window.to.toLocaleDateString()}`;
  }

  onDateRangeFilter(event: Event, knob: "start" | "end"): void {
    const range = this.readDateKnob(event, knob, this.dateFilterStart, this.dateFilterEnd);
    this.dateFilterStart = range.start;
    this.dateFilterEnd = range.end;
    this.applyDateFilter();
  }

  /** A story matches the search on its text, its author or where it was written. */
  private matchesStorySearch(story: Story): boolean {
    const keyword = this.storyKeywordFilter.trim().toLocaleLowerCase();
    if (!keyword) return true;
    return [story.storyText, story.user?.username, story.city, story.country]
      .some(value => typeof value === "string" && value.toLocaleLowerCase().includes(keyword));
  }

  private applyDateFilter(): void {
    const stories = this.stories.filter(story => this.matchesStorySearch(story));
    const window = this.dateWindow(this.minDate, this.maxDate, this.dateFilterStart, this.dateFilterEnd);
    if (!window) { this.filteredStories = stories; return; }
    this.filteredStories = stories.filter(story =>
      !story.date || (story.date >= window.from && story.date <= window.to));
  }

  onStoryKeywordFilter(event: Event): void {
    this.storyKeywordFilter = (event.target as HTMLInputElement).value;
    this.applyDateFilter();
  }

  clearStoryKeywordFilter(): void {
    this.storyKeywordFilter = '';
    this.applyDateFilter();
  }

  /** A comment matches the search on its text, its author or where it was written. */
  private matchesCommentSearch(comment: FileComment): boolean {
    const keyword = this.commentKeywordFilter.trim().toLocaleLowerCase();
    if (!keyword) return true;
    return [comment.commentText, comment.user?.username, comment.city, comment.country]
      .some(value => typeof value === "string" && value.toLocaleLowerCase().includes(keyword));
  }

  private applyCommentFilter(): void {
    const comments = this.locationComments.filter(comment => this.matchesCommentSearch(comment));
    const window = this.dateWindow(
      this.minCommentDate, this.maxCommentDate, this.commentDateFilterStart, this.commentDateFilterEnd);
    if (!window) { this.filteredComments = comments; return; }
    this.filteredComments = comments.filter(comment =>
      !comment.date || (comment.date >= window.from && comment.date <= window.to));
  }

  get commentDateFilterLabel(): string {
    const window = this.dateWindow(
      this.minCommentDate, this.maxCommentDate, this.commentDateFilterStart, this.commentDateFilterEnd);
    if (!window) return 'All time';
    return `${window.from.toLocaleDateString()} - ${window.to.toLocaleDateString()}`;
  }

  onCommentDateRangeFilter(event: Event, knob: "start" | "end"): void {
    const range = this.readDateKnob(
      event, knob, this.commentDateFilterStart, this.commentDateFilterEnd);
    this.commentDateFilterStart = range.start;
    this.commentDateFilterEnd = range.end;
    this.applyCommentFilter();
  }

  onCommentKeywordFilter(event: Event): void {
    this.commentKeywordFilter = (event.target as HTMLInputElement).value;
    this.applyCommentFilter();
  }

  clearCommentKeywordFilter(): void {
    this.commentKeywordFilter = '';
    this.applyCommentFilter();
  }

  get newsDateFilterLabel(): string {
    if (!this.minNewsDate || !this.maxNewsDate) return 'All time';
    const totalMs = this.maxNewsDate.getTime() - this.minNewsDate.getTime();
    const days = Math.ceil(totalMs / 86400000);
    const filtered = Math.floor(days * (this.newsDateFilterValue / 100));
    const start = new Date(this.maxNewsDate.getTime() - filtered * 86400000);
    return `${start.toLocaleDateString()} - ${this.maxNewsDate.toLocaleDateString()}`;
  }

  onNewsDateFilter(event: Event): void {
    this.newsDateFilterValue = parseInt((event.target as HTMLInputElement).value, 10);
    this.applyNewsDateFilter();
  }

  onNewsKeywordFilter(event: Event): void {
    this.newsKeywordFilter = (event.target as HTMLInputElement).value;
    this.applyNewsDateFilter();
  }

  clearNewsKeywordFilter(): void {
    this.newsKeywordFilter = '';
    this.applyNewsDateFilter();
  }

  private applyNewsDateFilter(): void {
    const keyword = this.newsKeywordFilter.trim().toLocaleLowerCase();
    const matchesKeyword = (pin: NewsPin): boolean => {
      if (!keyword) return true;
      return [pin.articleTitle, pin.description, pin.label, (pin as any).source]
        .filter((value): value is string => typeof value === 'string')
        .some(value => value.toLocaleLowerCase().includes(keyword));
    };

    if (!this.minNewsDate || !this.maxNewsDate) {
      this.filteredNewsPins = this.newsPins.filter(matchesKeyword);
      return;
    }
    const totalDays = (this.maxNewsDate.getTime() - this.minNewsDate.getTime()) / 86400000;
    const cutoff = new Date(
      this.maxNewsDate.getTime() - totalDays * (this.newsDateFilterValue / 100) * 86400000
    );
    this.filteredNewsPins = this.newsPins.filter(p =>
      (!p.createdAt || p.createdAt >= cutoff) && matchesKeyword(p)
    );
  }

  onStoryClick(story: Story): void {
    const ping = this.storyToPing(story);
    if (ping) {
      this.selectedStory = story;
      this.showStoryPopup = true;
      this.focusPing(ping);
    }
  }

  onCommentClick(comment: FileComment): void {
    const ping = this.commentToPing(comment);
    if (ping) this.focusPing(ping);
  }

  onNewsPinClick(pin: NewsPin): void {
    this.selectedNewsPin = pin;
    this.showNewsPopup = true;
    const ping = this.newsPinToPing(pin);
    if (ping) this.focusPing(ping);
  }

  onUserClick(user: UserWithLocation): void {
    const ping = this.userToPing(user);
    if (ping) {
      this.focusPing(ping);
      this.showDataPanel = false;
    }
  }

  focusPing(ping: ResolvedGlobePing | GlobePing): void {
    const resolved = this.isResolvedPing(ping) ? ping : this.resolveCustomPing(ping, 0);
    if (!resolved) return;

    this.activePingId = resolved.id;
    this.rotateToLocation(resolved.lat, resolved.lon);
    this.zoomSliderValue = Math.max(this.zoomSliderValue, resolved.zoom);
    this.camDistTarget = this.zoomSliderToCamDist(this.zoomSliderValue);
    this.lastBuiltZoom = -1;
  }

  focusPingById(id: string | number): void {
    const ping = this.getAllPings().find(p => p.id === String(id));
    if (ping) this.focusPing(ping);
  }

  focusNextPing(): void {
    const pings = this.getAllPings();
    if (!pings.length) return;
    this.pingTourIndex = (this.pingTourIndex + 1) % pings.length;
    this.focusPing(pings[this.pingTourIndex]);
  }

  startPingTour(intervalMs = 4500): void {
    this.stopPingTour();
    const pings = this.getAllPings();
    if (!pings.length) return;

    this.pingTourIndex = -1;
    this.focusNextPing();
    this.pingTourTimer = setInterval(() => this.focusNextPing(), Math.max(1200, intervalMs));
  }

  stopPingTour(): void {
    if (this.pingTourTimer) {
      clearInterval(this.pingTourTimer);
      this.pingTourTimer = null;
    }
  }

  private isResolvedPing(ping: ResolvedGlobePing | GlobePing): ping is ResolvedGlobePing {
    return typeof (ping as ResolvedGlobePing).id === 'string'
      && typeof ping.lat === 'number'
      && typeof ping.lon === 'number'
      && typeof (ping as ResolvedGlobePing).zoom === 'number';
  }

  private getAllPings(): ResolvedGlobePing[] {
    const storyPings = this.showStoriesPins ? this.filteredStories
      .map(story => this.storyToPing(story))
      .filter((ping): ping is ResolvedGlobePing => !!ping) : [];
    const commentPings = this.showStoriesPins ? this.filteredComments
      .map(comment => this.commentToPing(comment))
      .filter((ping): ping is ResolvedGlobePing => !!ping) : [];
    // Places a post's text mentions ride alongside the ping for where it was
    // written: a story from Toronto saying "something happened in Mexico" pings both.
    const mentionPings = this.showStoriesPins ? this.getMentionPings() : [];
    const newsPings = this.showNewsPins ? this.filteredNewsPins
      .map(pin => this.newsPinToPing(pin))
      .filter((ping): ping is ResolvedGlobePing => !!ping) : [];
    const customPings = this.showCustomPings ? this.customPings
      .map((ping, index) => this.resolveCustomPing(ping, index))
      .filter((ping): ping is ResolvedGlobePing => !!ping) : [];
    // User-placed custom pings ride the same 'custom' source (blue) and
    // therefore the same render/hover/click pipeline as the rest.
    const savedPings = this.showCustomPings ? this.userPings.map(p => ({
      id: `gping:${p.id}`,
      lat: p.lat,
      lon: p.lon,
      label: `📍 ${p.label || p.username || 'Ping'}`,
      zoom: 70,
      source: 'custom' as const,
      data: { type: 'gping' as const, ping: p },
    })) : [];
    const userPings = this.showUsersPins ? this.usersWithLocations
      .map(user => this.userToPing(user))
      .filter((ping): ping is ResolvedGlobePing => !!ping) : [];

    // Add country/city coordinates if enabled
    const coordPings: ResolvedGlobePing[] = [];
    if (this.showCountryCoords) {
      for (const [country, coords] of Object.entries(COUNTRY_COORDS)) {
        coordPings.push({
          id: `country:${country}`,
          lat: coords[0],
          lon: coords[1],
          label: country,
          zoom: 58,
          source: 'custom',
          data: { type: 'country', name: country },
        });
      }
    }
    if (this.showCityCoords) {
      for (const [city, coords] of Object.entries(CITY_COORDS)) {
        coordPings.push({
          id: `city:${city}`,
          lat: coords[0],
          lon: coords[1],
          label: this.formatCityLabelFromKey(city),
          zoom: 82,
          source: 'custom',
          data: { type: 'city', name: city },
        });
      }
    }
    if (this.showTownCoords) {
      for (const [town, coords] of Object.entries(TOWN_COORDS)) {
        coordPings.push({
          id: `town:${town}`,
          lat: coords[0],
          lon: coords[1],
          label: town,
          zoom: 70,
          source: 'custom',
          data: { type: 'town', name: town },
        });
      }
    }

    if (this.showWaterPins) {
      for (const body of OCEANS_AND_LAKES) {
        coordPings.push({
          id: `${body.type}:${body.name}`,
          lat: body.lat,
          lon: body.lon,
          label: body.name,
          zoom: body.type === 'ocean' ? 35 : 62,
          source: 'custom',
          data: { type: body.type, name: body.name },
        });
      }
    }

    const flightPings = this.showFlightsPins ? this.getFlightPings() : [];
    return [...flightPings, ...storyPings, ...commentPings, ...mentionPings, ...newsPings, ...customPings, ...savedPings, ...userPings, ...coordPings, ...this.getTomTomPings()];
  }

  /**
   * Pings for places named in story and comment text. Recomputed only when the
   * posts change (this runs inside the pin render loop, so it must not rescan
   * every frame).
   */
  private mentionPingsCache: { stories: Story[]; comments: FileComment[]; pings: ResolvedGlobePing[] } | null = null;

  private getMentionPings(): ResolvedGlobePing[] {
    const cache = this.mentionPingsCache;
    if (cache && cache.stories === this.filteredStories && cache.comments === this.filteredComments) {
      return cache.pings;
    }

    const pings: ResolvedGlobePing[] = [];
    const add = (place: PlaceMention, id: string, label: string, story?: Story, comment?: FileComment) => {
      pings.push({
        id,
        lat: place.lat,
        lon: place.lon,
        label,
        zoom: place.kind === 'city' ? 82 : 58,
        // Story red like the origin ping: these belong to the post, not to a place list.
        source: 'story',
        story,
        data: { type: 'mention', place: place.name, comment },
      });
    };

    for (const story of this.filteredStories) {
      for (const place of findPlaceMentions(story.storyText)) {
        add(place, `mention:story:${story.id}:${place.name}`,
          `${place.name} — mentioned by @${story.user?.username ?? 'a user'}`, story);
      }
    }
    for (const comment of this.filteredComments) {
      for (const place of findPlaceMentions(comment.commentText)) {
        add(place, `mention:comment:${comment.id}:${place.name}`,
          `${place.name} — mentioned in a comment`, undefined, comment);
      }
    }

    this.mentionPingsCache = { stories: this.filteredStories, comments: this.filteredComments, pings };
    return pings;
  }

  private tomTomFetchInProgress = false;

  private refreshTomTomDataIfNeeded(): void {
    if ((!this.showTomTomIncidents && !this.showTomTomFuel) || this.tomTomFetchInProgress) return;
    const [lon, lat] = this.getCenterLonLat();
    const zoom = Math.max(5, Math.min(12, this.camDistToTileZoom()));
    const moved = !this.tomTomLastCenter
      || Math.abs(this.tomTomLastCenter.lat - lat) > 0.2
      || Math.abs(this.tomTomLastCenter.lon - lon) > 0.2
      || this.tomTomLastCenter.zoom !== zoom;
    if (!moved || Date.now() - this.tomTomLastFetchAt < 30000) return;

    this.tomTomLastCenter = { lat, lon, zoom };
    this.tomTomLastFetchAt = Date.now();
    const requestStamp = ++this.tomTomRequestStamp;
    this.tomTomFetchInProgress = true;
    this.ngZone.run(() => {
      this.tomTomLoading = true;
      this.tomTomError = '';
    });
    const [centerLon, centerLat] = this.getCenterLonLat();
    const longitudeSpan = Math.min(2.5, Math.max(0.1, this.visibleCapDeg() * 2));
    const latitudeSpan = Math.min(2.5, Math.max(0.1, this.visibleCapDeg() * 2));
    const minLat = Math.max(-85, centerLat - latitudeSpan);
    const maxLat = Math.min(85, centerLat + latitudeSpan);
    const actualLatitudeSpan = maxLat - minLat;
    // boundedLongitudeSpan below is a half-width, but TomTom's 10,000 km²
    // incident limit applies to the full bounding box. Halving the width
    // (with a small margin) keeps the request valid instead of sending a box
    // twice the allowed area, which the server rejects with HTTP 400.
    const maxIncidentHalfWidth = actualLatitudeSpan > 0
      ? 4900 / (111.32 * 111.32 * Math.max(0.15, Math.cos(centerLat * Math.PI / 180)) * actualLatitudeSpan)
      : 0;
    const boundedLongitudeSpan = Math.min(longitudeSpan, maxIncidentHalfWidth);
    const incidentMinLon = Math.max(-180, centerLon - boundedLongitudeSpan);
    const incidentMaxLon = Math.min(180, centerLon + boundedLongitudeSpan);
    const requests: Promise<void>[] = [];
    if (this.showTomTomIncidents && incidentMaxLon > incidentMinLon && maxLat > minLat) {
      const query = new URLSearchParams({ minLon: String(incidentMinLon), minLat: String(minLat), maxLon: String(incidentMaxLon), maxLat: String(maxLat) });
      requests.push(fetch(`/tomtom/incidents?${query}`).then(async response => {
        if (!response.ok) throw await this.tomTomResponseError(response, 'Traffic incident lookup failed.');
        const data = await response.json();
        const features = data?.incidents || data?.features || [];
        if (requestStamp !== this.tomTomRequestStamp) return;
        const incidents = features.flatMap((feature: any, index: number) => {
          const coordinates = feature?.geometry?.coordinates;
          let lon = Number(coordinates?.[0]);
          let lat = Number(coordinates?.[1]);
          if (feature?.geometry?.type === 'LineString' && Array.isArray(coordinates?.[0])) {
            const mid = coordinates[Math.floor(coordinates.length / 2)];
            lon = Number(mid?.[0]); lat = Number(mid?.[1]);
          }
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
          const properties = feature.properties || {};
          const event = properties.events?.[0];
          return [{
            id: String(properties.id || properties.incidentId || `${index}:${lat.toFixed(4)}:${lon.toFixed(4)}`),
            lat, lon,
            category: Number(properties.iconCategory) || undefined,
            delay: Number(properties.delay) || undefined,
            road: properties.from || properties.roadNumbers?.[0],
            description: event?.description || event?.code || 'Traffic incident',
          }];
        });
        this.ngZone.run(() => this.tomTomIncidents = incidents);
      }));
    }

    if (this.showTomTomFuel) {
      const query = new URLSearchParams({ lat: String(centerLat), lon: String(centerLon), radius: '12000' });
      requests.push(fetch(`/tomtom/nearby-fuel?${query}`).then(async response => {
        if (!response.ok) throw await this.tomTomResponseError(response, 'Nearby gas-station lookup failed.');
        const data = await response.json();
        if (requestStamp !== this.tomTomRequestStamp) return;
        const stations = (data?.results || []).flatMap((result: any, index: number) => {
          const lat = Number(result?.position?.lat);
          const lon = Number(result?.position?.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
          return [{
            id: String(result.id || `${index}:${lat.toFixed(4)}:${lon.toFixed(4)}`),
            name: result.poi?.name || result.address?.freeformAddress || 'Gas station',
            lat, lon,
            address: result.address?.freeformAddress,
          }];
        });
        this.ngZone.run(() => this.tomTomFuelStations = stations);
      }));
    }

    void Promise.all(requests).catch(error => {
      if (requestStamp === this.tomTomRequestStamp) {
        const message = error instanceof Error ? error.message : 'TomTom data is unavailable.';
        this.ngZone.run(() => this.tomTomError = message);
      }
    }).finally(() => {
      if (requestStamp === this.tomTomRequestStamp) {
        this.tomTomFetchInProgress = false;
        this.ngZone.run(() => this.tomTomLoading = false);
        if (this.showTomTomIncidents || this.showTomTomFuel) this.tomTomLastFetchAt = Date.now();
      }
    });
  }

  private async tomTomResponseError(response: Response, fallback: string): Promise<Error> {
    try {
      const body = await response.json();
      if (typeof body?.error === 'string' && body.error.trim()) return new Error(body.error);
      if (typeof body?.message === 'string' && body.message.trim()) return new Error(body.message);
    } catch {
      // Fall through to an HTTP status message if the error body is not JSON.
    }
    return new Error(`${fallback} (HTTP ${response.status}).`);
  }

  /** Resolves the place name for a point and stores it in `tomTomLocation`.
   *  `openPanel` is false when the caller renders that data elsewhere (the
   *  drop-a-ping prompt) instead of opening the data panel. */
  private async lookupTomTomLocation(lat: number, lon: number, openPanel = true): Promise<void> {
    const key = `${lat.toFixed(3)}:${lon.toFixed(3)}`;
    if (this.tomTomReverseCache.has(key)) {
      this.tomTomLocation = { label: this.tomTomReverseCache.get(key)!, lat, lon };
      this.revealTomTomLocation(openPanel);
      return;
    }
    if (Date.now() - this.tomTomReverseLookupAt < 1000) return;
    this.tomTomReverseLookupAt = Date.now();
    this.tomTomLocation = { label: 'Resolving address…', lat, lon };
    this.tomTomError = '';
    const requestStamp = ++this.tomTomReverseRequestStamp;
    this.revealTomTomLocation(openPanel);
    try {
      const response = await fetch(`/tomtom/reverse-geocode?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
      if (!response.ok) throw await this.tomTomResponseError(response, 'Reverse geocoding is unavailable.');
      const data = await response.json();
      if (requestStamp !== this.tomTomReverseRequestStamp) return;
      const address = data?.addresses?.[0]?.address;
      const label = address?.freeformAddress || address?.municipality || address?.country || `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
      this.tomTomReverseCache.set(key, label);
      while (this.tomTomReverseCache.size > 100) this.tomTomReverseCache.delete(this.tomTomReverseCache.keys().next().value!);
      this.ngZone.run(() => this.tomTomLocation = { label, lat, lon });
      this.revealTomTomLocation(openPanel);
    } catch (error) {
      if (requestStamp === this.tomTomReverseRequestStamp) {
        const message = error instanceof Error ? error.message : 'Reverse geocoding is unavailable.';
        this.ngZone.run(() => this.tomTomError = message);
      }
    }
  }

  /** Switches the data panel to General → TomTom, unless suppressed. */
  private revealTomTomLocation(openPanel: boolean): void {
    if (!openPanel) return;
    this.activeDataTab = 'general';
    this.generalTab = 'tomtom';
    this.showDataPanel = true;
  }

  private async loadTomTomFlowSegment(lat: number, lon: number): Promise<void> {
    const requestStamp = ++this.tomTomFlowRequestStamp;
    this.tomTomFlowSegment = null;
    try {
      const zoom = Math.max(5, Math.min(18, this.camDistToTileZoom()));
      const response = await fetch(`/tomtom/traffic/flow-segment?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=${zoom}`);
      if (!response.ok) throw await this.tomTomResponseError(response, 'Road traffic details are unavailable.');
      const data = await response.json();
      if (requestStamp !== this.tomTomFlowRequestStamp) return;
      this.ngZone.run(() => this.tomTomFlowSegment = data?.flowSegmentData || data);
    } catch (error) {
      if (requestStamp === this.tomTomFlowRequestStamp) {
        const message = error instanceof Error ? error.message : 'Road traffic details are unavailable.';
        this.ngZone.run(() => this.tomTomError = message);
      }
    }
  }

  retryTomTomTraffic(): void {
    this.tomTomError = '';
    this.tomTomTrafficTileFailures.clear();
    this.tomTomTrafficTileRetryAt.clear();
    if (this.tomTomTrafficTileRetryTimer) clearTimeout(this.tomTomTrafficTileRetryTimer);
    this.tomTomTrafficTileRetryTimer = null;
    this.loadPendingTomTomTrafficTiles();
  }

  setTomTomTraffic(enabled: boolean): void {
    this.showTomTomTraffic = enabled;
    if (enabled) {
      this.updateTomTomTrafficTiles();
      this.scheduleTomTomTrafficTileRefresh();
    }
    if (enabled) {
      this.tomTomError = '';
      this.tomTomTrafficTileRetryAt.clear();
      this.tomTomTrafficTileFailures.clear();
      this.updateTomTomTrafficTiles();
      this.scheduleTomTomTrafficTileRefresh();
    }
    if (!enabled) {
      if (this.tomTomTrafficTileRefreshTimer) clearTimeout(this.tomTomTrafficTileRefreshTimer);
      if (this.tomTomTrafficTileRetryTimer) clearTimeout(this.tomTomTrafficTileRetryTimer);
      this.tomTomTrafficTileRefreshTimer = null;
      this.tomTomTrafficTileRetryTimer = null;
      this.tomTomTrafficTileRefreshGeneration++;
      this.tomTomTrafficTileKeys.clear();
      for (const tile of this.tomTomTrafficTiles.values()) tile.bitmap.close();
      this.tomTomTrafficTiles.clear();
      this.tomTomTrafficTileCacheOrder = [];
      this.tomTomTrafficTileFailures.clear();
      this.tomTomTrafficTileRetryAt.clear();
    }
  }

  setTomTomIncidents(enabled: boolean): void {
    this.showTomTomIncidents = enabled;
    if (enabled) {
      this.tomTomLastFetchAt = 0;
      this.tomTomLastCenter = null;
    } else this.tomTomIncidents = [];
  }

  setTomTomFuel(enabled: boolean): void {
    this.showTomTomFuel = enabled;
    if (enabled) {
      this.tomTomLastFetchAt = 0;
      this.tomTomLastCenter = null;
    } else this.tomTomFuelStations = [];
  }

  private getTomTomPings(): ResolvedGlobePing[] {
    const incidents = this.showTomTomIncidents ? this.tomTomIncidents.map(incident => ({
      id: `tomtom:incident:${incident.id}`,
      lat: incident.lat,
      lon: incident.lon,
      label: incident.road || incident.description || 'Traffic incident',
      zoom: 75,
      source: 'custom' as const,
      data: { type: 'tomtom-incident', incident },
    })) : [];
    const stations = this.showTomTomFuel ? this.tomTomFuelStations.map(station => ({
      id: `tomtom:fuel:${station.id}`,
      lat: station.lat,
      lon: station.lon,
      label: station.name,
      zoom: 78,
      source: 'custom' as const,
      data: { type: 'tomtom-fuel', station },
    })) : [];
    return [...incidents, ...stations];
  }

  private getFlightPings(): ResolvedGlobePing[] {
    const pings: ResolvedGlobePing[] = [];
    const limit = 500;
    const states = this.allFlightStates.slice(0, limit);

    for (const state of states) {
      if (state.length < 10) {
        console.warn('Skipping malformed flight state:', state);
        continue; // Ensure state has enough fields
      }
      const callsign = state[1];
      const lat = state[6];
      const lon = state[5];
      const heading = state[10];
      const altitude = state[7];
      const velocity = state[9];
      if (lat == null || lon == null || !callsign) continue;

      const isTracked = this.trackedFlights.some(f =>
        f.enabled && f.callsign && typeof f.callsign === 'string' && f.callsign.trim().toUpperCase() === callsign.toUpperCase()
      );

      let interpLat = lat;
      let interpLon = lon;
      if (isTracked && heading != null && velocity != null && state[3] != null) {
        const tp = Number(state[3]);
        const elapsed = (Date.now() / 1000) - tp;
        if (elapsed > 0 && elapsed < 120) {
          const headingRad = heading * Math.PI / 180;
          const distNm = (velocity * elapsed) / 3600;
          const latDelta = distNm / 60;
          const lonDelta = distNm / (60 * Math.cos(lat * Math.PI / 180));
          interpLat = lat + latDelta * Math.cos(headingRad);
          interpLon = lon + lonDelta * Math.sin(headingRad);
        }
      }

      pings.push({
        id: `flight:${callsign}`,
        lat: interpLat,
        lon: interpLon,
        label: callsign,
        zoom: 0,
        source: 'custom',
        data: {
          type: 'flight',
          callsign,
          heading,
          altitude,
          velocity,
          isTracked,
          registration: state[11],
          aircraftType: state[12],
          typeDescription: state[13],
          owner: state[14],
          hex: state[0],
          onGround: state[8],
          timePosition: state[3],
          lastContact: state[4],
        },
      });
    }

    for (const flight of this.trackedFlights) {
      if (!flight.enabled) continue;
      if (flight.originLat != null && flight.originLon != null) {
        pings.push({
          id: `airport:${flight.id}:origin`,
          lat: flight.originLat,
          lon: flight.originLon,
          label: flight.origin || 'Origin',
          zoom: 0,
          source: 'custom',
          data: { type: 'airport' },
        });
      }
      if (flight.destLat != null && flight.destLon != null) {
        pings.push({
          id: `airport:${flight.id}:dest`,
          lat: flight.destLat,
          lon: flight.destLon,
          label: flight.destination || 'Destination',
          zoom: 0,
          source: 'custom',
          data: { type: 'airport' },
        });
      }
    }

    return pings;
  }

  private newsPinToPing(pin: NewsPin): ResolvedGlobePing | null {
    if (pin.lat == null || pin.lon == null) return null;
    return {
      id: `news:${pin.id}`,
      lat: pin.lat,
      lon: pin.lon,
      label: pin.label || pin.articleTitle || 'News',
      zoom: pin.locationType === 'city' ? 82 : 58,
      source: 'news',
      newsPin: pin,
    };
  }
  saveCoords() {
    this.changeEditLatLon();
    const lat = Number(this.editLat);
    const lon = Number(this.editLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
    this.closeCoordsEditPopup();
    this.rotateToLocation(lat, lon);
  }
  changeEditLatLon() {
    this.editLat = parseFloat(this.editLatInput.nativeElement.value);
    this.editLon = parseFloat(this.editLonInput.nativeElement.value);
  }
  openCoordsEditPopup() {
    const [lon, lat] = this.getCenterLonLat();
    this.editLat = Number.isFinite(lat) ? lat : 0;
    this.editLon = Number.isFinite(lon) ? lon : 0;
    this.locationSearchTerm = '';
    this.locationSearchResults = [];
    this.isCoordsEditPopupOpen = true;
    this.inputtedParentRef.openOverlay();
  }
  closeCoordsEditPopup(): void {
    this.isCoordsEditPopupOpen = false;
    this.inputtedParentRef.closeOverlay();
  }
  filterLocationSearch() {
    const query = this.locationSearchTerm.trim().toLowerCase();
    if (!query) {
      this.locationSearchResults = [];
      return;
    }
    const results: Array<{ type: string; name: string; lat: number; lon: number }> = [];

    const searchMap = (map: Record<string, [number, number]>, type: string) => {
      for (const [key, coords] of Object.entries(map)) {
        if (key.toLowerCase().includes(query)) {
          results.push({ type, name: key, lat: coords[0], lon: coords[1] });
          if (results.length >= 20) break;
        }
      }
    };

    searchMap(COUNTRY_COORDS, 'Country');
    searchMap(CITY_COORDS, 'City');
    searchMap(TOWN_COORDS, 'Town');

    // Sort: exact matches first, then prefix, then substring
    results.sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aExact = aName === query ? 0 : aName.startsWith(query) ? 1 : 2;
      const bExact = bName === query ? 0 : bName.startsWith(query) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
      return a.name.localeCompare(b.name);
    });

    this.locationSearchResults = results.slice(0, 30);
  }
  selectLocation(result: { type: string; name: string; lat: number; lon: number }) {
    this.editLat = result.lat;
    this.editLon = result.lon;
    this.locationSearchTerm = '';
    this.locationSearchResults = [];
  }
  private userToPing(userWithLoc: UserWithLocation): ResolvedGlobePing | null {
    const user = userWithLoc.user;
    const coords = userWithLoc.city
      ? this.lookupCityCoords(userWithLoc.city, userWithLoc.country)
      : this.lookupCoords(COUNTRY_COORDS, userWithLoc.country);
    if (!coords) return null;
    return {
      id: `user:${user.id}`,
      lat: coords[0],
      lon: coords[1],
      label: `${user.username} (${this.formatLocationLabel(userWithLoc.city, userWithLoc.country)})`,
      zoom: userWithLoc.city ? 82 : 58,
      source: 'user',
      user: user,
      city: userWithLoc.city,
      country: userWithLoc.country,
    };
  }

  private commentToPing(comment: FileComment): ResolvedGlobePing | null {
    const coords = comment.city
      ? this.lookupCityCoords(comment.city, comment.country)
      : this.lookupCoords(COUNTRY_COORDS, comment.country);
    if (!coords) return null;
    return {
      id: `comment:${comment.id}`,
      lat: coords[0],
      lon: coords[1],
      label: comment.commentText?.slice(0, 80) || 'Comment',
      zoom: comment.city ? 82 : 58,
      source: 'story',
      data: { type: 'comment', comment },
    };
  }

  private storyToPing(story: Story): ResolvedGlobePing | null {
    const loc = this.resolveStoryLocation(story);
    if (!loc) return null;

    return {
      id: `story:${story.id ?? `${loc.label}:${story.date ?? ''}`}`,
      lat: loc.lat,
      lon: loc.lon,
      label: loc.label,
      zoom: loc.precision === 'city' ? 82 : 58,
      source: 'story',
      story,
    };
  }

  private resolveCustomPing(ping: GlobePing, index: number): ResolvedGlobePing | null {
    const lat = typeof ping.lat === 'number' ? ping.lat : undefined;
    const lon = typeof ping.lon === 'number' ? ping.lon : undefined;
    const coords = lat !== undefined && lon !== undefined
      ? [lat, lon] as [number, number]
      : this.lookupCityCoords(ping.city, ping.country) ?? this.lookupCoords(COUNTRY_COORDS, ping.country);

    if (!coords) return null;

    const label = ping.label || this.formatLocationLabel(ping.city, ping.country);
    return {
      id: `custom:${ping.id ?? `${label}:${index}`}`,
      lat: coords[0],
      lon: coords[1],
      label,
      zoom: ping.zoom ?? (ping.city ? 82 : 58),
      source: 'custom',
      data: ping.data,
    };
  }

  rotateToLocation(lat: number, lon: number): void {
    const latR = lat * Math.PI / 180;
    const lonR = lon * Math.PI / 180;
    const px = Math.cos(latR) * Math.sin(lonR);
    const py = Math.sin(latR);
    const pz = Math.cos(latR) * Math.cos(lonR);

    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(px * ux + py * uy + pz * uz) > 0.99) { ux = 1; uy = 0; uz = 0; }

    let rx = uy * pz - uz * py, ry = uz * px - ux * pz, rz = ux * py - uy * px;
    const rLen = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
    rx /= rLen; ry /= rLen; rz /= rLen;

    const bx = py * rz - pz * ry, by = pz * rx - px * rz, bz = px * ry - py * rx;
    this.rot = new Float32Array([rx, ry, rz, bx, by, bz, px, py, pz]);
  }

  // Filter users based on search term
  get filteredUsersWithLocations(): UserWithLocation[] {
    if (!this.userSearchTerm) {
      return this.usersWithLocations;
    }

    const searchTerm = this.userSearchTerm.toLowerCase();
    return this.usersWithLocations.filter(user => {
      // Filter by user name or ID
      const userName = user.user?.username?.toLowerCase() || '';
      const userId = user.user?.id?.toString() || '';
      return userName.includes(searchTerm) || userId.includes(searchTerm);
    });
  }

  onUserSearch(event: Event): void {
    this.userSearchTerm = (event.target as HTMLInputElement).value;
  }

  // =========================================================================
  // WebGL
  // =========================================================================
  private initWebGL(): void {
    const canvas = this.globeCanvasRef.nativeElement;
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false }) as WebGLRenderingContext;
    if (!gl) { console.error('WebGL not supported'); return; }
    this.gl = gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.vertShader = this.compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    this.fragShader = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, this.vertShader);
    gl.attachShader(prog, this.fragShader);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
      console.error('Shader link error:', gl.getProgramInfoLog(prog));
    this.prog = prog;

    this.posBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 1, -1, -1, 1,
      1, -1, 1, 1, -1, 1
    ]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    // placeholder 1×1 dark blue
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 80, 255]));

    this.detailTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]));
  }

  private compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      console.error('Shader compile error:', gl.getShaderInfoLog(s));
    return s;
  }

  // =========================================================================
  // Tile / texture system
  // =========================================================================

  // ---- coordinate helpers -------------------------------------------------

  private camDistToTileZoom(): number {
    const sd = Math.max(this.CAM_MIN - 1, this.camDist - 1.0);
    return Math.max(2, Math.min(this.SATELLITE_ZOOM_MAX,
      Math.round(2 + Math.log2(7.0 / sd))
    ));
  }

  private getCenterLonLat(): [number, number] {
    const R = this.rot;

    const vx = R[6];
    const vy = R[7];
    const vz = R[8];

    const lon = Math.atan2(vx, vz) * 180 / Math.PI;
    const lat = Math.asin(Math.max(-1, Math.min(1, vy))) * 180 / Math.PI;

    return [lon, lat];
  }

  private lonLatToTile(lon: number, lat: number, z: number): [number, number] {
    const n = Math.pow(2, z);
    const latRad = lat * Math.PI / 180;
    return [
      Math.max(0, Math.min(n - 1, Math.floor((lon + 180) / 360 * n))),
      Math.max(0, Math.min(n - 1,
        Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n)
      )),
    ];
  }

  /**
   * Angular radius (degrees) of the visible spherical cap.
   * Derived from the ray-sphere geometry: for a ray at half-FOV, the
   * sphere-surface angle from the viewing axis satisfies
   *   sin(α) = sin(halfFov) · camDist
   * so the cap angle = π − halfFov − α.
   */
  private visibleCapDeg(): number {
    const halfFov = 35 / 2 * Math.PI / 180;
    const sinA = Math.sin(halfFov) * this.camDist;
    if (sinA >= 1) return 90;
    return (Math.PI - halfFov - Math.asin(sinA)) * 180 / Math.PI;
  }

  // ---- texture canvas -----------------------------------------------------

  private buildTexCanvas(): void {
    this.texCanvas = document.createElement('canvas');
    this.texCanvas.width = this.TEX_SIZE;
    this.texCanvas.height = this.TEX_SIZE;
    this.texCtx = this.texCanvas.getContext('2d')!;
    this.texCtx.fillStyle = '#001a33';
    this.texCtx.fillRect(0, 0, this.TEX_SIZE, this.TEX_SIZE);
    this.detailTexCanvas = document.createElement('canvas');
    this.detailTexCanvas.width = this.TILE_SIZE;
    this.detailTexCanvas.height = this.TILE_SIZE;
    this.detailTexCtx = this.detailTexCanvas.getContext('2d')!;
    this.uploadTexture();
    this.uploadDetailTexture();
  }

  // ---- base tiles (zoom 2, 4×4 = 16 tiles, always visible) ---------------

  private loadBaseTiles(): void {
    const z = this.BASE_ZOOM;
    const n = Math.pow(2, z);
    let done = 0;
    const total = n * n;

    for (let ty = 0; ty < n; ty++) {
      for (let tx = 0; tx < n; tx++) {
        const cx = tx, cy = ty; // capture
        this.tileCacheService.getTile(z, cx, cy, (img) => {
          if (img) this.paintTile(img, cx, cy, z);
          if (++done === total) this.uploadTexture();
        });
      }
    }
  }

  // ---- detail tiles -------------------------------------------------------

  /**
   * Called every frame from the render loop.
   *
   * When the view has changed enough:
   *  1. Cancel any pending (not yet sent) tile requests for the old view.
   *  2. Record the new set of relevant tile keys in currentViewKeys.
   *  3. Repaint the texture from scratch using whatever is already decoded.
   *  4. Fire getTile() for tiles that aren't decoded yet; the callback
   *     paints and re-uploads only if the key is still in currentViewKeys.
   */
  private updateDetailTiles(): void {
    const tileZoom = this.camDistToTileZoom();
    if (tileZoom <= this.BASE_ZOOM) return;

    const [centerLon, centerLat] = this.getCenterLonLat();

    // Movement threshold: finer at high zoom so panning stays sharp.
    const threshold = tileZoom >= 12 ? 0.08
      : tileZoom >= 10 ? 0.25
        : tileZoom >= 7 ? 0.75 : 2.0;

    const zoomChanged = tileZoom !== this.lastBuiltZoom;
    const movedEnough = Math.abs(centerLon - this.lastBuiltLon) > threshold
      || Math.abs(centerLat - this.lastBuiltLat) > threshold;
    if (!zoomChanged && !movedEnough) return;

    // Commit new view state BEFORE any async work so re-entrant calls
    // from the same frame don't trigger duplicate updates.
    this.lastBuiltZoom = tileZoom;
    this.lastBuiltLon = centerLon;
    this.lastBuiltLat = centerLat;

    // Only a zoom change makes queued tiles useless. A pan keeps its neighbours
    // useful, and dropping the queue on every pan frame meant nothing finished
    // loading while the pointer was still moving — the atlas only filled in
    // after the drag ended. Late arrivals are still discarded by the key check.
    if (zoomChanged) this.tileCacheService.cancelPending();

    const needed = this.getVisibleTiles(tileZoom, centerLon, centerLat);
    if (needed.length === 0) return;

    const n = Math.pow(2, tileZoom);
    const minDx = Math.min(...needed.map(t => t.dx));
    const maxDx = Math.max(...needed.map(t => t.dx));
    const minDy = Math.min(...needed.map(t => t.dy));
    const maxDy = Math.max(...needed.map(t => t.dy));
    const [cx, cy] = this.lonLatToTile(centerLon, centerLat, tileZoom);
    this.detailAtlas = {
      enabled: true,
      zoom: tileZoom,
      originX: ((cx + minDx) % n + n) % n,
      originY: Math.max(0, Math.min(n - 1, cy + minDy)),
      cols: maxDx - minDx + 1,
      rows: maxDy - minDy + 1,
    };

    // Register the new view's key set so late-arriving callbacks can self-discard.
    this.currentViewKeys = new Set(needed.map(t => t.key));

    // Repaint the texture synchronously with whatever is already decoded.
    this.repaintTexture(tileZoom, needed);
    this.repaintDetailAtlas(needed);

    // Request all tiles; the service returns immediately from its image cache
    // if the tile was previously decoded, otherwise queues a batch fetch.
    for (const { tx, ty, key } of needed) {
      const ctZ = tileZoom, ctX = tx, ctY = ty, ctKey = key;
      this.pendingTiles++;
      this.isLoading = true;
      this.isLoadingEvent.emit(true);

      this.tileCacheService.getTile(ctZ, ctX, ctY, (img) => {
        this.pendingTiles = Math.max(0, this.pendingTiles - 1);
        if (this.pendingTiles === 0) {
          this.isLoading = false;
          this.isLoadingEvent.emit(false);
        }

        // Discard if the view has moved on while we were waiting.
        if (!this.currentViewKeys.has(ctKey)) {
          return;
        }
        if (!img) {
          return;
        }

        this.repaintDetailAtlas(needed);
      });
    }
  }

  private getVisibleTiles(tileZoom: number, centerLon: number, centerLat: number)
    : Array<{ tx: number; ty: number; key: string; dx: number; dy: number }> {
    const n = Math.pow(2, tileZoom);
    const [cx, cy] = this.lonLatToTile(centerLon, centerLat, tileZoom);
    const radius = this.getAdaptiveDetailRadius(tileZoom);
    const tiles: Array<{ tx: number; ty: number; key: string; dx: number; dy: number }> = [];

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = ((cx + dx) % n + n) % n;
        const ty = Math.max(0, Math.min(n - 1, cy + dy));
        const key = `${tileZoom}/${tx}/${ty}`;
        if (!tiles.some(t => t.key === key)) {
          tiles.push({ tx, ty, key, dx, dy });
        }
      }
    }

    return tiles.sort((a, b) => {
      const ar = Math.max(Math.abs(a.dx), Math.abs(a.dy));
      const br = Math.max(Math.abs(b.dx), Math.abs(b.dy));
      return ar - br || (Math.abs(a.dx) + Math.abs(a.dy)) - (Math.abs(b.dx) + Math.abs(b.dy));
    });
  }

  private getAdaptiveDetailRadius(tileZoom: number): number {
    if (tileZoom >= 17) return 3;
    if (tileZoom >= 15) return 4;
    return this.MAX_DETAIL_RADIUS;
  }

  /**
   * Repaint the whole texture from scratch using only already-decoded images.
   * Order: ocean fill → base zoom-2 layer → detail layer.
   * This runs synchronously; getTile() returns immediately from the image
   * cache when the tile is already decoded.
   */
  private repaintTexture(
    detailZoom: number,
    detailTiles: Array<{ tx: number; ty: number }>
  ): void {
    // Check if any base tiles are cached yet - if not, don't clear canvas (wait for base layer to load)
    const bz = this.BASE_ZOOM;
    const bn = Math.pow(2, bz);
    let hasBaseTiles = false;
    for (let ty = 0; ty < bn; ty++) {
      for (let tx = 0; tx < bn; tx++) {
        const key = `${bz}/${tx}/${ty}`;
        if (this.tileCacheService.getCachedTile(key)) {
          hasBaseTiles = true;
          break;
        }
      }
      if (hasBaseTiles) break;
    }

    if (!hasBaseTiles) {
      return;
    }

    this.texCtx.fillStyle = '#001a33';
    this.texCtx.fillRect(0, 0, this.TEX_SIZE, this.TEX_SIZE);

    // Always paint base layer (zoom 2) - ONLY use cached images, don't trigger fetches
    for (let ty = 0; ty < bn; ty++) {
      for (let tx = 0; tx < bn; tx++) {
        const key = `${bz}/${tx}/${ty}`;
        const cached = this.tileCacheService.getCachedTile(key);
        if (cached) {
          this.paintTile(cached, tx, ty, bz);
        }
      }
    }
    // Upload after all synchronous painting is done
    this.uploadTexture();
  }

  private repaintDetailAtlas(
    detailTiles: Array<{ tx: number; ty: number; key: string }>
  ): void {
    if (!this.detailTexCtx) return;

    const cols = Math.max(1, Math.min(this.MAX_ATLAS_TILES, this.detailAtlas.cols));
    const rows = Math.max(1, Math.min(this.MAX_ATLAS_TILES, this.detailAtlas.rows));
    const width = cols * this.TILE_SIZE;
    const height = rows * this.TILE_SIZE;

    if (this.detailTexCanvas.width !== width || this.detailTexCanvas.height !== height) {
      this.detailTexCanvas.width = width;
      this.detailTexCanvas.height = height;
      this.detailTexCtx = this.detailTexCanvas.getContext('2d')!;
    }

    this.detailTexCtx.clearRect(0, 0, width, height);

    const n = Math.pow(2, this.detailAtlas.zoom);
    for (const { tx, ty, key } of detailTiles) {
      const cached = this.tileCacheService.getCachedTile(key);
      if (!cached) continue;

      const col = ((tx - this.detailAtlas.originX) % n + n) % n;
      const row = ty - this.detailAtlas.originY;
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

      this.detailTexCtx.drawImage(
        cached,
        col * this.TILE_SIZE,
        row * this.TILE_SIZE,
        this.TILE_SIZE,
        this.TILE_SIZE
      );
    }

    this.detailAtlas.cols = cols;
    this.detailAtlas.rows = rows;
    this.uploadDetailTexture();
  }

  // ---- tile painting (Mercator → equirectangular) -------------------------

  /**
   * Paint one Mercator tile into the equirectangular texture canvas.
   *
   * The WebGL shader samples the texture as a simple equirectangular map
   * (lon/lat both linear).  Mercator tiles have a non-linear latitude
   * mapping that must be inverted row by row.
   *
   * Correct Web Mercator → lat conversion:
   *   latMax = atan(sinh(π · (1 − 2·ty/n)))
   *   latMin = atan(sinh(π · (1 − 2·(ty+1)/n)))
   */
  private paintTile(img: HTMLImageElement, tx: number, ty: number, z: number): void {
    const n = Math.pow(2, z);

    // Check if context is valid
    if (!this.texCtx) {
      return;
    }

    // Check if image is valid
    if (!img || img.width === 0 || img.height === 0) {
      return;
    }

    // Geographic bounds of this tile
    const lonMin = (tx / n) * 360 - 180;
    const lonMax = ((tx + 1) / n) * 360 - 180;
    const latMax = Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) * 180 / Math.PI;
    const latMin = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + 1) / n))) * 180 / Math.PI;

    // Equirectangular UV (v=0 at north pole)
    const uMin = (lonMin + 180) / 360;
    const uMax = (lonMax + 180) / 360;
    const vMin = 1 - (latMax + 90) / 180;
    const vMax = 1 - (latMin + 90) / 180;

    // Destination rect in texture pixels
    const destX = Math.round(uMin * this.TEX_SIZE);
    const destY = Math.round(vMin * this.TEX_SIZE);
    const destW = Math.max(1, Math.round((uMax - uMin) * this.TEX_SIZE));
    const destH = Math.max(1, Math.round((vMax - vMin) * this.TEX_SIZE));
    if (destW <= 0 || destH <= 0) return;

    // Decode source tile to pixel data
    const src = document.createElement('canvas');
    src.width = src.height = 256;
    const srcCtx = src.getContext('2d')!;
    srcCtx.drawImage(img, 0, 0, 256, 256);
    const srcPx = srcCtx.getImageData(0, 0, 256, 256).data;

    // Pre-compute Mercator Y at tile lat bounds (for srcFrac calculation)
    const mercMax = Math.log(Math.tan(Math.PI / 4 + latMax * Math.PI / 180 / 2));
    const mercMin = Math.log(Math.tan(Math.PI / 4 + latMin * Math.PI / 180 / 2));
    const mercRange = mercMax - mercMin;

    // Remap rows: equirectangular (linear lat) → Mercator source row
    const out = this.texCtx.createImageData(destW, destH);
    const dst = out.data;

    for (let row = 0; row < destH; row++) {
      // Geographic lat for this equirectangular row
      const latDeg = latMax - (row / destH) * (latMax - latMin);
      const latRad = latDeg * Math.PI / 180;

      // Mercator Y at this lat, normalised 0→1 inside the tile (0=top)
      const mercY = Math.log(Math.tan(Math.PI / 4 + latRad / 2));
      const srcFrac = (mercMax - mercY) / mercRange;
      const srcRow = Math.min(255, Math.max(0, Math.round(srcFrac * 255)));

      const srcOff = srcRow * 256 * 4;
      const dstOff = row * destW * 4;

      for (let col = 0; col < destW; col++) {
        const srcCol = Math.min(255, Math.max(0, Math.round((col / destW) * 255)));
        const si = srcOff + srcCol * 4;
        const di = dstOff + col * 4;
        dst[di] = srcPx[si];
        dst[di + 1] = srcPx[si + 1];
        dst[di + 2] = srcPx[si + 2];
        dst[di + 3] = 255;
      }
    }

    this.texCtx.putImageData(out, destX, destY);
  }

  private uploadTexture(): void {
    const gl = this.gl;
    if (!gl) return;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.texCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  private uploadDetailTexture(): void {
    const gl = this.gl;
    if (!gl || !this.detailTexCanvas) return;
    gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.detailTexCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  // =========================================================================
  // Render loop
  // =========================================================================
  private loop(): void {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(() => this.loop());

    // Update coordinates display
    const [lon, lat] = this.getCenterLonLat();
    this.coordsDisplay = `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;

    this.camDist += (this.camDistTarget - this.camDist) * 0.1;
    this.updateViewExtent();

    if (this.camDistToTileZoom() > this.BASE_ZOOM) {
      this.updateDetailTiles();
    }

    this.resizeCanvas();
    this.renderGlobe();
    this.updateTomTomTrafficTiles();
    this.renderTrafficTiles();
    this.renderPins();
    this.refreshTomTomDataIfNeeded();
    this.renderArcs();
  }

  private updateViewExtent(): void {
    const canvas = this.globeCanvasRef?.nativeElement;
    if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return;
    // Approximate the ground footprint at the globe's current camera distance.
    // This is intended as a scale cue, not survey-grade measurement.
    const globeRadiusPx = Math.min(canvas.clientWidth, canvas.clientHeight) * 0.42;
    const visibleFraction = Math.min(1, Math.max(0.02, canvas.clientWidth / (2 * globeRadiusPx)));
    const circumferenceMeters = 40_075_000;
    const widthMeters = circumferenceMeters * (this.camDist - 1) * 0.22 * visibleFraction;
    this.viewExtentMeters = Math.max(1, Math.round(widthMeters));
    this.viewExtentFeet = Math.max(1, Math.round(this.viewExtentMeters * 3.28084));
    // Keep the scale readable at every zoom: ten equal intervals provide a
    // consistent visual cue while the label uses a human-friendly unit.
    this.viewScaleSegments = Array.from({ length: 10 }, (_, index) => index + 1);
    this.viewScaleSegmentMeters = this.viewExtentMeters / 10;
  }

  private resizeCanvas(): void {
    const gc = this.globeCanvasRef.nativeElement;
    const dc = this.detailCanvasRef.nativeElement;
    const pc = this.pinCanvasRef.nativeElement;
    const w = gc.clientWidth, h = gc.clientHeight;
    if (gc.width !== w || gc.height !== h) {
      gc.width = dc.width = pc.width = w;
      gc.height = dc.height = pc.height = h;
    }
  }

  private renderGlobe(): void {
    const gl = this.gl;
    if (!gl) return;
    const w = this.globeCanvasRef.nativeElement.width;
    const h = this.globeCanvasRef.nativeElement.height;

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0.05, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);

    gl.uniform1i(gl.getUniformLocation(this.prog, 'u_tex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.prog, 'u_detailTex'), 1);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_camDist'), this.camDist);
    gl.uniform2f(gl.getUniformLocation(this.prog, 'u_resolution'), w, h);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_detailEnabled'), this.detailAtlas.enabled ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_detailZoom'), this.detailAtlas.zoom);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_detailOriginX'), this.detailAtlas.originX);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_detailOriginY'), this.detailAtlas.originY);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_detailCols'), this.detailAtlas.cols);
    gl.uniform1f(gl.getUniformLocation(this.prog, 'u_detailRows'), this.detailAtlas.rows);

    // this.rot is row-major.  uniformMatrix3fv(transpose=false) expects
    // column-major, so passing this.rot as-is effectively transposes it —
    // which is exactly what the shader needs (it applies R^T to the hit
    // point to map from view space back to world/texture space).
    gl.uniformMatrix3fv(gl.getUniformLocation(this.prog, 'u_rot'), false, this.rot);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  // =========================================================================
  // Pin rendering (2D overlay)
  // =========================================================================
  private renderTrafficTiles(): void {
    const canvas = this.detailCanvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.showTomTomTraffic) return;

    for (const key of this.tomTomTrafficTileKeys) {
      const tile = this.tomTomTrafficTiles.get(key);
      if (!tile) continue;
      const [z, x, y] = key.split('/').map(Number);
      this.drawTomTomTrafficTile(ctx, tile.bitmap, z, x, y, canvas.width, canvas.height);
    }
  }

  private drawTomTomTrafficTile(ctx: CanvasRenderingContext2D, image: ImageBitmap, z: number, x: number, y: number, width: number, height: number): void {
    const n = Math.pow(2, z);
    const latMin = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 1) / n))) * 180 / Math.PI;
    const latMax = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
    const lonMin = x / n * 360 - 180;
    const lonMax = (x + 1) / n * 360 - 180;
    const sampleCount = 6;
    ctx.save();
    ctx.globalAlpha = 0.82;
    for (let row = 0; row < sampleCount; row++) {
      const north = latMax - (row / sampleCount) * (latMax - latMin);
      const south = latMax - ((row + 1) / sampleCount) * (latMax - latMin);
      for (let column = 0; column < sampleCount; column++) {
        const west = lonMin + (column / sampleCount) * (lonMax - lonMin);
        const east = lonMin + ((column + 1) / sampleCount) * (lonMax - lonMin);
        const nw = this.projectPin(north, west, width, height);
        const ne = this.projectPin(north, east, width, height);
        const sw = this.projectPin(south, west, width, height);
        const se = this.projectPin(south, east, width, height);
        const visibleCorners = [nw, ne, sw, se].filter((point): point is { x: number; y: number } => point !== null);
        if (visibleCorners.length < 2) continue;
        const dx = visibleCorners.reduce((sum, point) => sum + point.x, 0) / visibleCorners.length;
        const dy = visibleCorners.reduce((sum, point) => sum + point.y, 0) / visibleCorners.length;
        const horizontalWidths = [nw && ne ? Math.hypot(ne.x - nw.x, ne.y - nw.y) : 0, sw && se ? Math.hypot(se.x - sw.x, se.y - sw.y) : 0].filter(value => value > 0);
        const verticalHeights = [nw && sw ? Math.hypot(sw.x - nw.x, sw.y - nw.y) : 0, ne && se ? Math.hypot(se.x - ne.x, se.y - ne.y) : 0].filter(value => value > 0);
        const cellWidth = horizontalWidths.reduce((sum, value) => sum + value, 0) / horizontalWidths.length;
        const cellHeight = verticalHeights.reduce((sum, value) => sum + value, 0) / verticalHeights.length;
        if (!Number.isFinite(cellWidth) || !Number.isFinite(cellHeight) || cellWidth <= 0 || cellHeight <= 0) continue;
        const sx = (column / sampleCount) * image.width;
        const sy = (row / sampleCount) * image.height;
        ctx.drawImage(image, sx, sy, image.width / sampleCount, image.height / sampleCount,
          dx - cellWidth / 2, dy - cellHeight / 2, Math.max(1, cellWidth), Math.max(1, cellHeight));
      }
    }
    ctx.restore();
  }

  private loadTomTomTrafficTile(key: string): void {
    const [z, x, y] = key.split('/').map(Number);
    this.tomTomPendingTrafficTiles.add(key);
    void fetch(`/tomtom/traffic/flow-tile?z=${z}&x=${x}&y=${y}`)
      .then(async response => {
        if (!response.ok) throw await this.tomTomResponseError(response, 'Traffic flow tile request failed');
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.toLowerCase().includes('image/'))
          throw new Error(`TomTom traffic flow returned an unexpected response (${contentType || 'unknown content type'}).`);
        return createImageBitmap(await response.blob());
      })
      .then(bitmap => {
        this.tomTomPendingTrafficTiles.delete(key);
        if (!this.showTomTomTraffic || !this.tomTomTrafficTileKeys.has(key)) {
          bitmap.close();
          this.loadPendingTomTomTrafficTiles();
          return;
        }
        const previous = this.tomTomTrafficTiles.get(key);
        previous?.bitmap.close();
        this.tomTomTrafficTiles.set(key, { bitmap, fetchedAt: Date.now() });
        if (this.tomTomError.startsWith('Traffic flow is unavailable:'))
          this.ngZone.run(() => this.tomTomError = '');
        this.tomTomTrafficTileFailures.delete(key);
        this.tomTomTrafficTileRetryAt.delete(key);
        this.tomTomTrafficTileCacheOrder = this.tomTomTrafficTileCacheOrder.filter(cached => cached !== key);
        this.tomTomTrafficTileCacheOrder.push(key);
        while (this.tomTomTrafficTileCacheOrder.length > this.TOMTOM_TRAFFIC_TILE_CACHE_LIMIT) {
          const expiredKey = this.tomTomTrafficTileCacheOrder.shift();
          if (expiredKey) {
            this.tomTomTrafficTiles.get(expiredKey)?.bitmap.close();
            this.tomTomTrafficTiles.delete(expiredKey);
          }
        }
        this.loadPendingTomTomTrafficTiles();
      })
      .catch(error => {
        this.tomTomPendingTrafficTiles.delete(key);
        const failures = (this.tomTomTrafficTileFailures.get(key) || 0) + 1;
        this.tomTomTrafficTileFailures.set(key, failures);
        const retryDelay = Math.min(5 * 60_000, 15_000 * 2 ** Math.min(failures - 1, 4));
        this.tomTomTrafficTileRetryAt.set(key, Date.now() + retryDelay);
        const detail = error instanceof Error ? error.message : 'Unknown error';
        this.ngZone.run(() => this.tomTomError = `Traffic flow is unavailable: ${detail}`);
        this.loadPendingTomTomTrafficTiles();
        this.scheduleTomTomTrafficTileRetry();
      });
  }

  private loadPendingTomTomTrafficTiles(): void {
    const available = this.TOMTOM_MAX_TRAFFIC_TILE_REQUESTS - this.tomTomPendingTrafficTiles.size;
    if (available <= 0) return;
    const now = Date.now();
    for (const key of this.tomTomTrafficTileKeys) {
      if (this.tomTomPendingTrafficTiles.has(key) || this.tomTomTrafficTiles.has(key)) continue;
      if ((this.tomTomTrafficTileRetryAt.get(key) || 0) > now) continue;
      this.loadTomTomTrafficTile(key);
      if (this.tomTomPendingTrafficTiles.size >= this.TOMTOM_MAX_TRAFFIC_TILE_REQUESTS) break;
    }
  }

  private scheduleTomTomTrafficTileRetry(): void {
    if (this.tomTomTrafficTileRetryTimer || !this.showTomTomTraffic) return;
    const now = Date.now();
    const pendingRetryTimes = [...this.tomTomTrafficTileKeys]
      .map(key => this.tomTomTrafficTileRetryAt.get(key))
      .filter((retryAt): retryAt is number => retryAt !== undefined && retryAt > now);
    if (!pendingRetryTimes.length) return;
    const delay = Math.min(...pendingRetryTimes) - now;
    this.tomTomTrafficTileRetryTimer = setTimeout(() => {
      this.tomTomTrafficTileRetryTimer = null;
      this.loadPendingTomTomTrafficTiles();
      this.scheduleTomTomTrafficTileRetry();
    }, delay);
  }

  private updateTomTomTrafficTiles(): void {
    if (!this.showTomTomTraffic) {
      this.tomTomTrafficTileKeys.clear();
      return;
    }
    const [lon, lat] = this.getCenterLonLat();
    const z = Math.max(5, Math.min(12, this.camDistToTileZoom()));
    const [cx, cy] = this.lonLatToTile(lon, lat, z);
    const radius = 1;
    const nextKeys = new Set<string>();
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = ((cx + dx) % (1 << z) + (1 << z)) % (1 << z);
        const y = cy + dy;
        if (y >= 0 && y < (1 << z)) nextKeys.add(`${z}/${x}/${y}`);
      }
    }
    if (nextKeys.size !== this.tomTomTrafficTileKeys.size || [...nextKeys].some(key => !this.tomTomTrafficTileKeys.has(key))) {
      this.tomTomTrafficTileKeys = nextKeys;
      this.scheduleTomTomTrafficTileRefresh();
      this.loadPendingTomTomTrafficTiles();
      this.scheduleTomTomTrafficTileRetry();
    }
  }

  private scheduleTomTomTrafficTileRefresh(): void {
    if (this.tomTomTrafficTileRefreshTimer) clearTimeout(this.tomTomTrafficTileRefreshTimer);
    const generation = ++this.tomTomTrafficTileRefreshGeneration;
    this.tomTomTrafficTileRefreshTimer = setTimeout(() => {
      this.tomTomTrafficTileRefreshTimer = null;
      if (generation !== this.tomTomTrafficTileRefreshGeneration || !this.showTomTomTraffic) return;
      const maxAgeMs = 60_000;
      const staleKeys = [...this.tomTomTrafficTileKeys].filter(key => {
        const tile = this.tomTomTrafficTiles.get(key);
        return tile && Date.now() - tile.fetchedAt >= maxAgeMs;
      });
      for (const key of staleKeys) {
        this.tomTomTrafficTiles.get(key)?.bitmap.close();
        this.tomTomTrafficTiles.delete(key);
      }
      this.loadPendingTomTomTrafficTiles();
      this.scheduleTomTomTrafficTileRefresh();
    }, 60_000);
  }

  private renderPins(): void {
    const canvas = this.pinCanvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    for (const ping of this.getAllPings()) {
      const proj = this.projectPin(ping.lat, ping.lon, w, h);
      if (!proj) continue;
      const { x, y } = proj;
      const isActive = this.activePingId === ping.id;

      const color = ping.source === 'story' ? pingTypeColors[0]
        : ping.source === 'news' ? pingTypeColors[1]
          : ping.source === 'user' ? pingTypeColors[2]
            : pingTypeColors[3];

      // Determine if this is a city, country or town ping (special case)
      let pingColor = color;
      if (ping.source === 'custom') {
        const ptype = (ping.data as any)?.type;
        if (ptype === 'town') {
          pingColor = pingTypeColors[6]; // Town color
        } else if (ping.city) {
          pingColor = pingTypeColors[4];  // City color
        } else if (ping.country) {
          pingColor = pingTypeColors[5];  // Country color
        }
      }

      const flightData = ping.data as any;
      const isTomTomFeature = flightData?.type === 'tomtom-incident' || flightData?.type === 'tomtom-fuel';
      const isFlight = flightData?.type === 'flight';
      const isAirport = flightData?.type === 'airport';

      if (isTomTomFeature) {
        this.drawTomTomIcon(ctx, x, y, flightData?.type === 'tomtom-incident' ? '#ff4d4f' : '#57d68d', flightData?.type === 'tomtom-incident' ? '!' : '$');
        if (this.hoveredPin?.id === ping.id || isActive) {
          ctx.font = 'bold 12px sans-serif';
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.lineWidth = 3;
          ctx.strokeText(ping.label, x + 9, y - 8);
          ctx.fillText(ping.label, x + 9, y - 8);
        }
      } else if (isFlight) {
        this.drawPlaneIcon(ctx, x, y, flightData?.heading, isActive, flightData?.isTracked);

        // Show callsign on hover for flights
        if (this.hoveredPin?.id === ping.id) {
          ctx.font = 'bold 12px sans-serif';
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = 'rgba(0,0,0,0.8)';
          ctx.lineWidth = 3;
          ctx.strokeText(flightData?.callsign || ping.label, x + 8, y - 8);
          ctx.fillText(flightData?.callsign || ping.label, x + 8, y - 8);
        }
      } else {
        const grad = ctx.createRadialGradient(x, y, 0, x, y, 10);
        grad.addColorStop(0, `rgba(${pingColor}, ${isActive ? '1' : '0.9'})`);
        grad.addColorStop(1, `rgba(${pingColor}, 0)`);
        ctx.beginPath();
        ctx.arc(x, y, isActive ? 14 : 10, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();


        ctx.beginPath();
        ctx.arc(x, y, isActive ? 5 : 4, 0, Math.PI * 2);
        // Update icon color to match ping type
        ctx.fillStyle = ping.source === 'story' ? 'rgb(255, 68, 68)'
          : ping.source === 'news' ? 'rgb(255, 180, 50)'
            : ping.source === 'user' ? 'rgb(85, 136, 255)'
              : (ping.source === 'custom' && (ping.data as any)?.type === 'town') ? 'rgb(100, 200, 100)'
                : (ping.source === 'custom' && ping.city) ? 'rgb(255, 100, 100)'
                  : (ping.source === 'custom' && ping.country) ? 'rgb(255, 200, 100)'
                    : 'rgb(74, 170, 255)';

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;

        const s = isActive ? 7 : 6;
        switch (ping.source) {
          case 'story':
            this.drawStoryIcon(ctx, x, y, s);
            break;
          case 'news':
            this.drawNewsIcon(ctx, x, y, s);
            break;
          case 'user':
            this.drawUserIcon(ctx, x, y, s);
            break;
          default:
            // For custom pings, consider town vs city vs country
            if ((ping.data as any)?.type === 'town') {
              this.drawTownIcon(ctx, x, y, s);
            } else if (ping.city) {
              this.drawCustomIcon(ctx, x, y, s);
            } else if (ping.country) {
              this.drawCustomIcon(ctx, x, y, s);
            } else {
              this.drawCustomIcon(ctx, x, y, s);
            }
            break;
        }

        if (this.hoveredPin?.id === ping.id || isActive) {
          ctx.font = 'bold 12px sans-serif';
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = 'rgba(0,0,0,0.8)';
          ctx.lineWidth = 3;
          ctx.strokeText(ping.label, x + 8, y - 8);
          ctx.fillText(ping.label, x + 8, y - 8);
        }
      }
    }
  }

  private drawTomTomIcon(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, symbol: string): void {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#10202a';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, x, y + 0.5);
    ctx.restore();
  }

  private drawPlaneIcon(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number | undefined | null, isActive: boolean, isTracked: boolean = false): void {
    const size = isActive ? 8 : 6;
    const headingRad = heading != null ? (heading * Math.PI / 180) - Math.PI / 2 : 0;
    const glowSize = isActive ? 18 : 14;
    const color = isTracked ? '#00ddff' : '#ffdd00';

    const grad = ctx.createRadialGradient(x, y, 0, x, y, glowSize);
    grad.addColorStop(0, isTracked ? 'rgba(0, 221, 255, 0.4)' : 'rgba(255, 220, 0, 0.4)');
    grad.addColorStop(1, 'rgba(255, 220, 0, 0)');
    ctx.beginPath();
    ctx.arc(x, y, glowSize, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    if (heading != null) {
      const lineLen = 30;
      const endX = x + Math.cos(headingRad) * lineLen;
      const endY = y + Math.sin(headingRad) * lineLen;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.strokeStyle = isTracked ? '#00ddff' : '#ffdd00';
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(headingRad);

    const s = size;

    // Draw a more realistic airplane shape
    ctx.beginPath();

    // Fuselage
    ctx.moveTo(s * 1.2, 0);
    ctx.lineTo(s * 0.4, -s * 0.3);
    ctx.lineTo(s * 0.4, s * 0.3);
    ctx.closePath();

    // Wings
    ctx.moveTo(s * 0.4, -s * 0.3);
    ctx.lineTo(-s * 0.2, -s * 0.8);
    ctx.lineTo(-s * 0.2, s * 0.8);
    ctx.lineTo(s * 0.4, s * 0.3);

    // Tail
    ctx.moveTo(-s * 0.2, -s * 0.8);
    ctx.lineTo(-s * 0.6, -s * 0.4);
    ctx.lineTo(-s * 0.6, s * 0.4);
    ctx.lineTo(-s * 0.2, s * 0.8);

    ctx.closePath();

    ctx.fillStyle = color;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (isTracked && !isActive) {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#00ddff';
      ctx.globalAlpha = 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawStoryIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const hw = s * 0.8, hh = s * 1.1;
    const left = x - hw, top = y - hh;
    ctx.beginPath();
    ctx.moveTo(left + 2, top);
    ctx.lineTo(left + hw * 2 - 2, top);
    ctx.quadraticCurveTo(left + hw * 2, top, left + hw * 2, top + 2);
    ctx.lineTo(left + hw * 2, top + hh * 2 - 2);
    ctx.quadraticCurveTo(left + hw * 2, top + hh * 2, left + hw * 2 - 2, top + hh * 2);
    ctx.lineTo(left + 2, top + hh * 2);
    ctx.quadraticCurveTo(left, top + hh * 2, left, top + hh * 2 - 2);
    ctx.lineTo(left, top + 2);
    ctx.quadraticCurveTo(left, top, left + 2, top);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();

    ctx.restore();
  }

  private renderArcs(): void {
    const allArcs = [...this.arcs, ...this.flightArcs];
    if (!allArcs.length) return;
    const canvas = this.pinCanvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;

    for (const arc of allArcs) {
      const steps = 40;
      const pts: { x: number; y: number }[] = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = this.greatCircleInterpolate(arc.from.lat, arc.from.lon, arc.to.lat, arc.to.lon, t);
        const proj = this.projectPin(p.lat, p.lon, w, h);
        if (proj) pts.push(proj);
      }

      if (pts.length < 2) continue;

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.strokeStyle = arc.color || '#ffdd00';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.6;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.3;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }

  private greatCircleInterpolate(lat1: number, lon1: number, lat2: number, lon2: number, t: number): { lat: number; lon: number } {
    const φ1 = lat1 * Math.PI / 180, λ1 = lon1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180, λ2 = lon2 * Math.PI / 180;

    const Δφ = φ2 - φ1, Δλ = λ2 - λ1;
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    const δ = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    if (δ < 0.001) {
      return { lat: lat1 + (lat2 - lat1) * t, lon: lon1 + (lon2 - lon1) * t };
    }

    const A = Math.sin((1 - t) * δ) / Math.sin(δ);
    const B = Math.sin(t * δ) / Math.sin(δ);

    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);

    return {
      lat: Math.atan2(z, Math.sqrt(x * x + y * y)) * 180 / Math.PI,
      lon: Math.atan2(y, x) * 180 / Math.PI,
    };
  }

  private drawNewsIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const hw = s, hh = s * 0.85;
    const left = x - hw, top = y - hh;
    ctx.beginPath();
    ctx.moveTo(left + 2, top);
    ctx.lineTo(left + hw * 2 - 2, top);
    ctx.quadraticCurveTo(left + hw * 2, top, left + hw * 2, top + 2);
    ctx.lineTo(left + hw * 2, top + hh * 2 - 2);
    ctx.quadraticCurveTo(left + hw * 2, top + hh * 2, left + hw * 2 - 2, top + hh * 2);
    ctx.lineTo(left + 2, top + hh * 2);
    ctx.quadraticCurveTo(left, top + hh * 2, left, top + hh * 2 - 2);
    ctx.lineTo(left, top + 2);
    ctx.quadraticCurveTo(left, top, left + 2, top);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(left + 3, top + 3, hw * 2 - 6, 4);

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    const ly = top + 10;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(left + 3, ly + i * 4);
      ctx.lineTo(left + hw * 2 - 3, ly + i * 4);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(left + (hw * 2) / 2, ly);
    ctx.lineTo(left + (hw * 2) / 2, ly + 8);
    ctx.stroke();
  }

  private drawCustomIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    ctx.beginPath();
    ctx.arc(x, y - s * 0.15, s * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x - s * 0.75, y - s * 0.15);
    ctx.quadraticCurveTo(x, y + s, x + s * 0.75, y - s * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawTownIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    // Simple house/town-shaped icon
    ctx.beginPath();
    ctx.moveTo(x - s * 0.6, y + s * 0.2);
    ctx.lineTo(x, y - s * 0.8);
    ctx.lineTo(x + s * 0.6, y + s * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.rect(x - s * 0.45, y + s * 0.2, s * 0.9, s * 0.7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - s * 0.08, y + s * 0.55, s * 0.16, s * 0.35);
    ctx.fillStyle = '#000000';
  }

  private drawUserIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const hw = s * 0.55, hh = s * 0.7;
    const top = y - hh;

    ctx.beginPath();
    ctx.arc(x, top, s * 0.3, Math.PI, 0);
    ctx.lineTo(x + hw, top + s * 0.3);
    ctx.lineTo(x + hw * 0.75, top + hh + s * 0.15);
    ctx.lineTo(x - hw * 0.75, top + hh + s * 0.15);
    ctx.lineTo(x - hw, top + s * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, top + s * 0.05, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  private projectPin(latDeg: number, lngDeg: number, w: number, h: number)
    : { x: number; y: number } | null {
    const lat = latDeg * Math.PI / 180;
    const lng = lngDeg * Math.PI / 180;
    const px = Math.cos(lat) * Math.sin(lng);
    const py = Math.sin(lat);
    const pz = Math.cos(lat) * Math.cos(lng);

    const R = this.rot;
    const rx = R[0] * px + R[1] * py + R[2] * pz;
    const ry = R[3] * px + R[4] * py + R[5] * pz;
    const rz = R[6] * px + R[7] * py + R[8] * pz;
    if (rz < -0.1) return null;

    const fov = 35 * Math.PI / 180;
    const f = 1.0 / Math.tan(fov / 2);
    const asp = w / h;
    const denom = this.camDist - rz;
    return {
      x: ((f / asp) * rx / denom * 0.5 + 0.5) * w,
      y: (1 - (f * ry / denom * 0.5 + 0.5)) * h,
    };
  }

  // =========================================================================
  // Input handling
  // =========================================================================
  private bindMouseEvents(): void {
    const gc = this.globeCanvasRef.nativeElement;
    gc.addEventListener('mousedown', e => this.onMouseDown(e));
    gc.addEventListener('mousemove', e => this.onMouseMove(e));
    gc.addEventListener('mouseup', () => this.onMouseUp());
    gc.addEventListener('mouseleave', () => this.onMouseUp());
    gc.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    gc.addEventListener('click', e => this.onClick(e));
  }

  private bindTouchEvents(): void {
    const gc = this.globeCanvasRef.nativeElement;
    let lastDist = 0;
    let isZooming = false; // Track if we're in zoom mode

    // Prevent pull-to-refresh on mobile
    gc.addEventListener('touchstart', (e) => {
      // Check if the touch started on the globe canvas
      if (e.target === gc) {
        // Prevent default behavior for touchstart on canvas to prevent pull-to-refresh
        e.preventDefault();
      }
    }, { passive: false });

    gc.addEventListener('touchstart', e => {
      if (e.touches.length === 1) {
        this.isDragging = true;
        this.dragMoved = false;
        this.touchLongPressFired = false;
        this.lastX = e.touches[0].clientX;
        this.lastY = e.touches[0].clientY;
        this.touchStartX = this.lastX;
        this.touchStartY = this.lastY;
        isZooming = false; // Reset zoom state
        this.beginTouchLongPress();
      } else if (e.touches.length === 2) {
        this.clearTouchLongPress();
        lastDist = this.touchDist(e);
        isZooming = true; // Set zoom mode
      }
    }, { passive: true });

    gc.addEventListener('touchmove', e => {
      if (e.touches.length === 1 && this.isDragging && !isZooming) {
        const dx = e.touches[0].clientX - this.lastX;
        const dy = e.touches[0].clientY - this.lastY;
        // Moving the globe with a finger is a drag, not a tap: without this the
        // lift at the end of a spin still looked like a tap on bare globe.
        if (Math.hypot(e.touches[0].clientX - this.touchStartX, e.touches[0].clientY - this.touchStartY) > this.TOUCH_TAP_SLOP) {
          this.dragMoved = true;
          this.clearTouchLongPress();
        }
        this.lastX = e.touches[0].clientX;
        this.lastY = e.touches[0].clientY;
        this.applyDrag(dx, dy);
      } else if (e.touches.length === 2) {
        const dist = this.touchDist(e);
        const delta = lastDist - dist;
        lastDist = dist;
        this.camDistTarget = Math.max(this.CAM_MIN,
          Math.min(this.CAM_MAX, this.camDistTarget + delta * 0.004));
        this.syncSliderFromDist();
      }
    }, { passive: true });

    gc.addEventListener('touchend', (e) => {
      this.isDragging = false;
      isZooming = false; // Reset zoom state when touch ends
      this.lastTouchEndAt = Date.now();
      this.clearTouchLongPress();

      // A globe drag, or the long press that already opened the pin prompt, is
      // not a tap on anything.
      if (this.dragMoved || this.touchLongPressFired) {
        this.touchLongPressFired = false;
        return;
      }

      // Handle tap on a pin (if not a drag)
      if (e.changedTouches.length > 0) {
        const touch = e.changedTouches[0];
        const rect = gc.getBoundingClientRect();
        const x = touch.clientX - rect.left;
        const y = touch.clientY - rect.top;

        // Create a mock event object for pin click logic
        const mockEvent = {
          clientX: touch.clientX,
          clientY: touch.clientY,
          preventDefault: () => { },
          stopPropagation: () => { }
        };

        // Call the pin click handler directly (similar to onClick but for touch)
        this.handleClickOnPin(mockEvent as any);
      }
    }, { passive: true });

    gc.addEventListener('touchcancel', () => {
      this.isDragging = false;
      isZooming = false;
      this.clearTouchLongPress();
      this.dragMoved = true; // a cancelled touch is never a tap
    }, { passive: true });
  }

  /**
   * Resting a finger on the globe drops a pin there. A tap or a spin must not:
   * the clock is cancelled the moment the finger travels past the tap slop, a
   * second finger lands, or the finger lifts.
   */
  private beginTouchLongPress(): void {
    this.clearTouchLongPress();
    this.touchLongPressTimer = setTimeout(() => {
      this.touchLongPressTimer = null;
      if (!this.isDragging || this.dragMoved) return;
      const canvas = this.globeCanvasRef?.nativeElement;
      if (!canvas) return;
      const clientX = this.touchStartX;
      const clientY = this.touchStartY;
      const probe = { clientX, clientY, preventDefault: () => { }, stopPropagation: () => { } };
      // A pin under the finger has its own tap popup; only bare globe drops one.
      if (this.findPingAtEvent(probe as any)) return;
      const rect = canvas.getBoundingClientRect();
      const loc = this.screenToLatLon(clientX - rect.left, clientY - rect.top);
      if (!loc) return;
      this.touchLongPressFired = true;
      // The place data for this point is shown inside the ping prompt.
      void this.promptPingSave(loc.lat, loc.lon);
      void this.lookupTomTomLocation(loc.lat, loc.lon, !this.showPingSavePrompt);
    }, this.TOUCH_LONG_PRESS_MS);
  }

  private clearTouchLongPress(): void {
    if (this.touchLongPressTimer === null) return;
    clearTimeout(this.touchLongPressTimer);
    this.touchLongPressTimer = null;
  }

  // Handle pin clicks specifically for touch events
  private handleClickOnPin(e: any): void {
    if (this.dragMoved) return;
    const ping = this.findPingAtEvent(e);
    if (!ping) {
      this.flightArcs = [];
      // Bare globe: a tap does nothing here. Dropping a pin is the long press
      // in beginTouchLongPress, so spinning the globe never opens the prompt.
      return;
    }

    const allPings = this.getAllPings();
    const sameLocationPings = allPings.filter(p =>
      Math.abs(p.lat - ping.lat) < 0.001 && Math.abs(p.lon - ping.lon) < 0.001
    );

    if (sameLocationPings.length > 1) {
      this.selectedClusterPings = sameLocationPings;
      this.clusterLocationLabel = ping.label;
      this.showClusterPopup = true;
      this.focusPing(ping);
      return;
    }

    if (ping.source === 'news' && ping.newsPin) {
      this.selectedNewsPin = ping.newsPin;
      this.showNewsPopup = true;
      return;
    }

    if (ping.source === 'story' && ping.story) {
      this.selectedStory = ping.story;
      this.showStoryPopup = true;
      this.focusPing(ping);
      return;
    }

    if (ping.source === 'user' && ping.user) {
      this.selectedUser = ping.user;
      this.selectedUserPing = ping;
      this.showUserPopup = true;
      this.focusPing(ping);
      return;
    }

    const pingData = ping.data as any;
    if (pingData?.type === 'tomtom-incident') {
      this.tomTomLocation = { label: pingData.incident.road || pingData.incident.description || 'Traffic incident', lat: ping.lat, lon: ping.lon };
      this.focusPing(ping);
      this.activeDataTab = 'general';
      this.generalTab = 'tomtom';
      this.showDataPanel = true;
      void this.loadTomTomFlowSegment(ping.lat, ping.lon);
      return;
    }
    if (pingData?.type === 'tomtom-fuel') {
      this.tomTomLocation = { label: pingData.station.name, lat: ping.lat, lon: ping.lon };
      this.focusPing(ping);
      this.activeDataTab = 'general';
      this.generalTab = 'tomtom';
      this.showDataPanel = true;
      return;
    }
    if (pingData?.type === 'gping') {
      this.selectedPingDetail = pingData.ping as GlobeUserPing;
      this.showPingDetailPopup = true;
      this.focusPing(ping);
      return;
    }

    if (pingData?.type === 'flight') {
      this.onFlightClick(ping);
      return;
    }

    if (ping.source === 'custom' && pingData && ['city', 'town', 'country'].includes(pingData.type)) {
      this.fetchWikipedia(pingData.name, ping);
      return;
    }

    this.focusPing(ping);
    this.pingClicked.emit({
      id: ping.id,
      label: ping.label,
      lat: ping.lat,
      lon: ping.lon,
      data: ping.data,
    });
  }

  private touchDist(e: TouchEvent): number {
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private onMouseDown(e: MouseEvent): void {
    this.isDragging = true;
    this.dragMoved = false;
    this.lastX = e.clientX; this.lastY = e.clientY;
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.isDragging) {
      this.checkPinHover(e);
      // Only position tooltip if we have a hover and it's a flight
      if (this.hoveredFlightCallsign) {
        this.positionTooltip(e);
      }
      return;
    }
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
    this.lastX = e.clientX; this.lastY = e.clientY;
    this.applyDrag(dx, dy);
  }

  private onMouseUp(): void { this.isDragging = false; }

  private positionTooltip(e: MouseEvent): void {
    if (!this.hoveredFlightCallsign) return;

    const tooltip = document.querySelector('.flight-tooltip') as HTMLElement;
    if (!tooltip) return;

    // Position the tooltip near the mouse cursor
    tooltip.style.left = (e.clientX + 10) + 'px';
    tooltip.style.top = (e.clientY - 10) + 'px';
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.zoomSliderValue = Math.max(0, Math.min(100, this.zoomSliderValue - e.deltaY * 0.035));
    this.camDistTarget = this.zoomSliderToCamDist(this.zoomSliderValue);
  }

  private onClick(e: MouseEvent): void {
    // Touch browsers fire a click after the finger lifts. Taps and long presses
    // are already handled by the touch listeners, and a drag must not open the
    // pin prompt, so that ghost click is ignored.
    if (Date.now() - this.lastTouchEndAt < 800) return;
    if (this.dragMoved) return;
    const ping = this.findPingAtEvent(e);
    if (!ping) {
      this.flightArcs = [];
      // Empty space: offer to drop a custom ping at that exact spot.
      const canvas = this.globeCanvasRef.nativeElement;
      const rect = canvas.getBoundingClientRect();
      const loc = this.screenToLatLon(e.clientX - rect.left, e.clientY - rect.top);
      if (loc) {
        // The place data for this point is shown inside the ping prompt, so the
        // TomTom data panel is only opened when no prompt could be shown.
        void this.promptPingSave(loc.lat, loc.lon);
        void this.lookupTomTomLocation(loc.lat, loc.lon, !this.showPingSavePrompt);
      }
      return;
    }

    const allPings = this.getAllPings();
    const sameLocationPings = allPings.filter(p =>
      Math.abs(p.lat - ping.lat) < 0.001 && Math.abs(p.lon - ping.lon) < 0.001
    );

    if (sameLocationPings.length > 1) {
      this.selectedClusterPings = sameLocationPings;
      this.clusterLocationLabel = ping.label;
      this.showClusterPopup = true;
      this.focusPing(ping);
      return;
    }

    if (ping.source === 'news' && ping.newsPin) {
      this.selectedNewsPin = ping.newsPin;
      this.showNewsPopup = true;
      return;
    }

    if (ping.source === 'story' && ping.story) {
      this.selectedStory = ping.story;
      this.showStoryPopup = true;
      this.focusPing(ping);
      return;
    }

    if (ping.source === 'user' && ping.user) {
      this.selectedUser = ping.user;
      this.selectedUserPing = ping;
      this.showUserPopup = true;
      this.focusPing(ping);
      return;
    }

    const pingData = ping.data as any;
    if (pingData?.type === 'gping') {
      this.selectedPingDetail = pingData.ping as GlobeUserPing;
      this.showPingDetailPopup = true;
      this.focusPing(ping);
      return;
    }

    if (pingData?.type === 'flight') {
      this.onFlightClick(ping);
      return;
    }

    if (ping.source === 'custom' && pingData && ['city', 'town', 'country'].includes(pingData.type)) {
      this.fetchWikipedia(pingData.name, ping);
      return;
    }

    this.focusPing(ping);
    this.pingClicked.emit({
      id: ping.id,
      label: ping.label,
      lat: ping.lat,
      lon: ping.lon,
      data: ping.data,
    });
  }

  private applyDrag(dx: number, dy: number): void {
    const h = this.globeCanvasRef.nativeElement.clientHeight || 600;
    const fov = 35 * Math.PI / 180;
    const f = 1.0 / Math.tan(fov / 2);
    // The camera orbits a unit sphere, so the thing under the pointer sits
    // (camDist - 1) from the lens, not camDist. Dividing by the centre distance
    // left the rotation growing as you zoomed in: past the slider's halfway mark
    // the terrain swept by dozens of times faster than the cursor. Scaling by
    // the altitude instead keeps the ground pinned to the pointer at any zoom.
    const altitude = Math.max(0.00005, this.camDist - 1);
    const speed = altitude / ((h / 2) * f);
    const ax = dy * speed, ay = dx * speed;
    const cx = Math.cos(ax), sx = Math.sin(ax);
    const cy = Math.cos(ay), sy = Math.sin(ay);
    const Rx = new Float32Array([1, 0, 0, 0, cx, -sx, 0, sx, cx]);
    const Ry = new Float32Array([cy, 0, sy, 0, 1, 0, -sy, 0, cy]);
    this.rot = this.mul3(this.mul3(Ry, Rx), this.rot) as Float32Array<ArrayBuffer>;
  }

  private checkPinHover(e: MouseEvent): void {
    const ping = this.findPingAtEvent(e);
    this.hoveredPin = ping ? { id: ping.id, label: ping.label, x: 0, y: 0 } : null;

    // Set hovered flight callsign if hovering over a flight
    if (ping && ping.data && (ping.data as any).type === 'flight') {
      this.hoveredFlightCallsign = (ping.data as any).callsign || ping.label;
    } else {
      this.hoveredFlightCallsign = null;
    }
  }

  private findPingAtEvent(e: MouseEvent): ResolvedGlobePing | null {
    const canvas = this.pinCanvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const w = canvas.width, h = canvas.height;
    let closest: { ping: ResolvedGlobePing; distance: number; x: number; y: number } | null = null;

    for (const ping of this.getAllPings()) {
      const proj = this.projectPin(ping.lat, ping.lon, w, h);
      if (!proj) continue;
      const dx = proj.x - mx, dy = proj.y - my;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < 14 && (!closest || distance < closest.distance)) {
        closest = { ping, distance, x: proj.x, y: proj.y };
      }
    }

    if (closest) {
      this.hoveredPin = { id: closest.ping.id, label: closest.ping.label, x: closest.x, y: closest.y };
      return closest.ping;
    }

    // Clear the hover state if no ping is found
    this.hoveredPin = null;
    return null;
  }

  // =========================================================================
  // Slider ↔ camDist conversion
  // =========================================================================
  private syncSliderFromDist(): void {
    this.zoomSliderValue = Math.round(this.camDistToZoomSlider(this.camDistTarget));
  }
  private zoomSliderToCamDist(v: number): number {
    const t = Math.max(0, Math.min(100, v)) / 100;
    return 1 + (this.CAM_MAX - 1) * Math.pow((this.CAM_MIN - 1) / (this.CAM_MAX - 1), t);
  }
  private camDistToZoomSlider(dist: number): number {
    const s = Math.max(this.CAM_MIN - 1, Math.min(this.CAM_MAX - 1, dist - 1));
    return 100 * Math.log(s / (this.CAM_MAX - 1)) /
      Math.log((this.CAM_MIN - 1) / (this.CAM_MAX - 1));
  }

  // =========================================================================
  // Location helpers
  // =========================================================================
  private resolveStoryLocation(story: Story)
    : { lat: number; lon: number; label: string; precision: 'city' | 'country' } | null {
    const city = this.lookupCityCoords(story.city, story.country);
    if (city) return {
      lat: city[0], lon: city[1],
      label: this.formatLocationLabel(story.city, story.country),
      precision: 'city',
    };
    const country = this.lookupCoords(COUNTRY_COORDS, story.country);
    if (country && story.country)
      return { lat: country[0], lon: country[1], label: story.country, precision: 'country' };
    return null;
  }

  private lookupCityCoords(city?: string, country?: string): [number, number] | undefined {
    if (!city) return undefined;
    const tc = city.trim(), tco = country?.trim();
    const part = tc.split(',')[0]?.trim();
    const candidates = [
      tco ? `${tc}, ${tco}` : '', tc,
      part && tco ? `${part}, ${tco}` : '', part || '',
    ].filter(Boolean);
    for (const c of candidates) {
      const r = this.lookupCoords(CITY_COORDS, c);
      if (r) return r;
    }

    // Try substring/prefix matching — effective for "Montreal" → "Montreal, Quebec - Canada"
    const nPart = this.normalizeName(part || tc);
    if (nPart) {
      for (const [key, coords] of Object.entries(CITY_COORDS)) {
        const nKey = this.normalizeName(key);
        const keyCityPart = nKey.split(',')[0]?.trim();
        if (keyCityPart && (keyCityPart === nPart || keyCityPart.startsWith(nPart) || keyCityPart.includes(nPart))) {
          return coords;
        }
        if (nKey.includes(nPart)) return coords;
      }
    }

    // If no exact match, try fuzzy matching on the city name without country
    if (tc) {
      const fuzzyMatch = this.fuzzyLookupCity(CITY_COORDS, tc);
      if (fuzzyMatch) return fuzzyMatch;
    }

    // If country is provided, try to match with just the country name
    if (tco) {
      const countryMatch = this.lookupCoords(COUNTRY_COORDS, tco);
      if (countryMatch) {
        const citiesWithCountry = Object.keys(CITY_COORDS).filter(cityKey =>
          cityKey.includes(tco) || cityKey.includes(this.normalizeName(tco))
        );
        if (citiesWithCountry.length > 0) {
          // Use substring/prefix matching against city part
          const nSearch = this.normalizeName(part || tc);
          for (const key of citiesWithCountry) {
            const nKey = this.normalizeName(key);
            const keyCityPart = nKey.split(',')[0]?.trim();
            if (keyCityPart && (keyCityPart === nSearch || keyCityPart.startsWith(nSearch) || keyCityPart.includes(nSearch))) {
              return CITY_COORDS[key];
            }
          }
          // Fallback: return the first city in the matched country
          return CITY_COORDS[citiesWithCountry[0]];
        }
      }
    }

    return undefined;
  }

  private lookupCoords(map: Record<string, [number, number]>, name?: string)
    : [number, number] | undefined {
    if (!name) return undefined;
    const t = name.trim();
    if (map[t]) return map[t];
    const n = this.normalizeName(t);
    // Try exact match first, then fuzzy match
    const exactMatch = Object.entries(map).find(([k]) => this.normalizeName(k) === n)?.[1];
    if (exactMatch) return exactMatch;

    // If no exact match, try fuzzy matching for city names
    if (map === CITY_COORDS) {
      return this.fuzzyLookupCity(map, t);
    }

    return undefined;
  }



  private fuzzyLookupCity(map: Record<string, [number, number]>, name: string): [number, number] | undefined {
    const threshold = 0.4; // Lowered threshold — Levenshtein is harsh on prefix/substring matches

    const normalizedSearch = this.normalizeName(name);
    const searchCityPart = normalizedSearch.split(',')[0]?.trim();

    // First try substring/prefix matching (much more effective for partial matches)
    if (searchCityPart) {
      for (const [key, coords] of Object.entries(map)) {
        const nKey = this.normalizeName(key);
        const keyCityPart = nKey.split(',')[0]?.trim();
        if (keyCityPart && (keyCityPart === searchCityPart || keyCityPart.startsWith(searchCityPart) || keyCityPart.includes(searchCityPart))) {
          return coords;
        }
      }
    }

    // Fallback to Levenshtein-based similarity
    const matches = Object.keys(map).map(cityKey => {
      const normalizedCity = this.normalizeName(cityKey);
      const similarity = this.calculateSimilarity(normalizedSearch, normalizedCity);
      return { city: cityKey, similarity };
    }).filter(match => match.similarity >= threshold)
      .sort((a, b) => b.similarity - a.similarity);

    if (matches.length > 0) {
      return map[matches[0].city];
    }

    return undefined;
  }

  private calculateSimilarity(s1: string, s2: string): number {
    // Using a simple Levenshtein distance ratio approach
    const longer = s1.length > s2.length ? s1 : s2;
    const shorter = s1.length > s2.length ? s2 : s1;

    if (longer.length === 0) {
      return 1.0;
    }

    const distance = this.levenshteinDistance(longer, shorter);
    return (longer.length - distance) / longer.length;
  }

  private levenshteinDistance(s1: string, s2: string): number {
    // Simple implementation of Levenshtein distance algorithm
    if (s1.length < s2.length) {
      return this.levenshteinDistance(s2, s1);
    }

    const row = Array(s2.length + 1).fill(0);
    for (let j = 0; j < row.length; j++) {
      row[j] = j;
    }

    for (let i = 1; i <= s1.length; i++) {
      let prev = i - 1;
      for (let j = 0; j < s2.length; j++) {
        let val;
        if (s1[i - 1] === s2[j]) {
          val = prev;
        } else {
          val = Math.min(
            row[j],
            row[j + 1],
            prev
          ) + 1;
        }
        prev = row[j + 1];
        row[j + 1] = val;
      }
    }

    return row[s2.length];
  }

  private normalizeName(s: string): string {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s*,\s*/g, ', ')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  private titleCase(s: string): string {
    if (!s) return s;
    return s.replace(/_/g, ' ')
      .split(/[\s\-\/ ,]+/)
      .map(w => w ? (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) : '')
      .filter(Boolean)
      .join(' ');
  }

  private formatCityLabelFromKey(key: string): string {
    const parts = key.split(',').map(p => p.trim()).filter(Boolean);
    const name = this.titleCase(parts[0]);
    if (parts.length === 1) return name;
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      const countryMatch = Object.keys(COUNTRY_COORDS).find(c => this.normalizeName(c) === this.normalizeName(p));
      if (countryMatch) return `${name}, ${countryMatch}`;
    }
    const canadianProvinces = ['Ontario', 'Quebec', 'British Columbia', 'Alberta', 'Manitoba', 'Saskatchewan', 'Nova Scotia', 'New Brunswick', 'Newfoundland and Labrador', 'Prince Edward Island', 'Northwest Territories', 'Yukon', 'Nunavut',
      'on', 'qc', 'bc', 'ab', 'mb', 'sk', 'ns', 'nb', 'nl', 'pe', 'nt', 'yt', 'nu'];
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      if (canadianProvinces.map(x => this.normalizeName(x)).includes(this.normalizeName(p))) return `${name}, Canada`;
    }
    const rest = parts.slice(1).map(p => this.titleCase(p)).join(', ');
    return `${name}${rest ? ', ' + rest : ''}`;
  }

  filterCoordinates() {
    if (!this.searchQuery) {
      this.filteredCityCoords = CITY_COORDS;
      this.filteredTownCoords = TOWN_COORDS;
      this.filteredCountryCoords = COUNTRY_COORDS;
      return;
    }
    const query = this.searchQuery.toLowerCase();
    const filterCoords = (coords: Record<string, [number, number]>) => {
      return Object.keys(coords)
        .filter(key => key.toLowerCase().includes(query))
        .reduce((obj, key) => {
          obj[key] = coords[key];
          return obj;
        }, {} as Record<string, [number, number]>);
    };
    this.filteredCityCoords = filterCoords(CITY_COORDS);
    this.filteredTownCoords = filterCoords(TOWN_COORDS);
    this.filteredCountryCoords = filterCoords(COUNTRY_COORDS);
  }
  formatLocationLabel(city?: string, country?: string): string {
    const c = city?.trim(), co = country?.trim();
    return (c && co) ? `${c}, ${co}` : c || co || 'Unknown location';
  }

  keepOriginalOrder = () => 0;

  private mul3(a: Float32Array, b: Float32Array): Float32Array {
    const r = new Float32Array(9);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return r;
  }

  @HostListener('document:mouseup')
  onDocMouseUp(): void { this.isDragging = false; }

  /** Esc dismisses the drop-a-pin prompt, same as its × / Cancel buttons. */
  @HostListener('document:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    if (!this.showPingSavePrompt) return;
    event.preventDefault();
    this.cancelPingSave();
  }
}