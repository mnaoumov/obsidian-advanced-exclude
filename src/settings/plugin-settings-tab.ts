import type { PluginSettingsTabBaseConstructorParams } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import type { SettingDefinitionItem } from 'obsidian';

import { appendCodeBlock } from '@mnaoumov/obsidian-lib/html-element';
import { confirm } from '@mnaoumov/obsidian-lib/modals/confirm';
import { PluginSettingsTabBase } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import {
  convertAsyncToSync,
  invokeAsyncSafely
} from '@mnaoumov/typescript-lib/async';
import { Setting } from 'obsidian';

import type { ExcludedNowReport } from '../explain/excluded-now.ts';
import type { PathExplanation } from '../explain/path-explanation.ts';
import type { IgnorePatternsComponent } from '../patterns/ignore-patterns-component.ts';
import type { PatternFinding } from '../patterns/pattern-validation.ts';
import type { PluginSettingsComponent } from './plugin-settings-component.ts';
import type {
  PluginSettings,
  SettingsProfile
} from './plugin-settings.ts';

import {
  GIT_IGNORE_FILE,
  OBSIDIAN_IGNORE_FILE
} from '../constants.ts';
import { renderExcludedNow } from '../explain/excluded-now-view.ts';
import { renderPathExplanation } from '../explain/path-explanation.ts';
import { attachPatternValidation } from '../patterns/pattern-findings-view.ts';
import { validatePatterns } from '../patterns/pattern-validation.ts';
import { ProfileEditModal } from '../profiles/profile-edit-modal.ts';
import { getProfileChoices } from '../profiles/profile-suggest-modal.ts';
import {
  createProfileId,
  createUniqueProfileName,
  duplicateProfile,
  saveProfile
} from '../profiles/profiles.ts';
import { validatePropertyRules } from '../soft-exclude/property-rules.ts';
import {
  ExcludeMenuLayer,
  ExcludeMode
} from './plugin-settings.ts';

const README_URL = 'https://github.com/mnaoumov/obsidian-advanced-exclude';
const GITIGNORE_SYNTAX_URL = 'https://git-scm.com/docs/gitignore#_pattern_format';

// A dropdown value cannot be `null`, and a profile id never contains a space.
const BASE_SETTINGS_VALUE = 'base settings';

interface SoftExcludeFeatureToggle {
  readonly description: string;
  readonly name: string;
  readonly propertyName: 'shouldSoftExcludeFromGraph' | 'shouldSoftExcludeFromOtherFeatures' | 'shouldSoftExcludeFromSearch' | 'shouldSoftExcludeFromUnlinkedMentions';
}

const SOFT_EXCLUDE_FEATURE_TOGGLES: readonly SoftExcludeFeatureToggle[] = [
  {
    description: 'Whether ignored files are left out of the search view.',
    name: 'Soft: exclude from search',
    propertyName: 'shouldSoftExcludeFromSearch'
  },
  {
    description: 'Whether ignored files are left out of the graph and the local graph.',
    name: 'Soft: exclude from graph',
    propertyName: 'shouldSoftExcludeFromGraph'
  },
  {
    description: 'Whether ignored files are left out of unlinked mentions, in the Backlinks and Outgoing links panes and in backlinks shown in a note.',
    name: 'Soft: exclude from unlinked mentions',
    propertyName: 'shouldSoftExcludeFromUnlinkedMentions'
  },
  {
    description: 'Whether ignored files are left out of everything else Obsidian\'s own Excluded files covers: the quick switcher, link suggestions, Bases, the tag pane, the property type list and embedded search queries.',
    name: 'Soft: exclude from other features',
    propertyName: 'shouldSoftExcludeFromOtherFeatures'
  }
];

interface SuggestionRemovalToggle {
  readonly description: string;
  readonly name: string;
  readonly propertyName: 'shouldRemoveFromLinkSuggestions' | 'shouldRemoveFromQuickSwitcher';
}

const SUGGESTION_REMOVAL_TOGGLES: readonly SuggestionRemovalToggle[] = [
  {
    description: 'Whether soft-excluded files are removed from the quick switcher entirely.',
    name: 'Soft: remove from the quick switcher',
    propertyName: 'shouldRemoveFromQuickSwitcher'
  },
  {
    description: 'Whether soft-excluded files are removed from the link suggestions of the editor entirely.',
    name: 'Soft: remove from link suggestions',
    propertyName: 'shouldRemoveFromLinkSuggestions'
  }
];

interface PluginSettingsTabConstructorParams extends PluginSettingsTabBaseConstructorParams<PluginSettings> {
  readonly collectExcludedNow: (this: void) => Promise<ExcludedNowReport>;
  readonly explainTypedPath: (this: void, typedPath: string) => Promise<null | PathExplanation>;
  readonly ignorePatternsComponent: IgnorePatternsComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

export class PluginSettingsTab extends PluginSettingsTabBase<PluginSettings> {
  private readonly collectExcludedNow: () => Promise<ExcludedNowReport>;
  // Kept across re-renders, so a refresh of the tab does not lose the path being explained.
  private explainedPath = '';
  private readonly explainTypedPath: (typedPath: string) => Promise<null | PathExplanation>;
  private readonly ignorePatternsComponent: IgnorePatternsComponent;
  // Kept across re-renders, like `explainedPath`.
  private isExcludedNowShown = false;
  private readonly profileSettingsComponent: PluginSettingsComponent;

  public constructor(params: PluginSettingsTabConstructorParams) {
    super(params);
    this.collectExcludedNow = params.collectExcludedNow;
    this.explainTypedPath = params.explainTypedPath;
    this.ignorePatternsComponent = params.ignorePatternsComponent;
    this.profileSettingsComponent = params.pluginSettingsComponent;
  }

  public override async hideAsync(): Promise<void> {
    await super.hideAsync();
    await this.ignorePatternsComponent.processConfigChanges();
  }

  protected override getSettingDefinitionItems(): SettingDefinitionItem[] {
    return [
      this.settingGroupEx({
        heading: 'Every device: plugin settings, carried by Obsidian Sync',
        items: [
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Patterns to ignore files and folders on every device.');
              f.createEl('br');
              f.appendText('Each pattern should be on a new line.');
              f.createEl('br');
              f.appendText('Uses ');
              f.createEl('a', { href: GITIGNORE_SYNTAX_URL, text: 'gitignore' });
              f.appendText(' syntax.');
              f.createEl('br');
              f.appendText('See ');
              f.createEl('a', { href: `${README_URL}/blob/main/demo-vault/02%20Whitelist%20with%20negation.md`, text: 'Whitelist with negation' });
              f.appendText(' for how to allow only certain files.');
              f.createEl('br');
              f.appendText('The patterns are stored in the plugin settings, so Obsidian Sync carries them to your other devices.');
            }),
            name: 'Global patterns',
            render: (setting) => {
              setting
                .addTextArea((textArea) => {
                  textArea.setPlaceholder('foo/bar/*\n!foo/bar/baz.md');
                  textArea.inputEl.addClass('ignore-patterns-control');
                  this.bind({
                    propertyName: 'ignorePatterns',
                    valueComponent: textArea
                  });
                  addPatternFindings(setting, textArea.inputEl);
                });
              this.addApplyButton(setting);
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Patterns to soft-exclude on every device, whatever the exclude mode: the files stay in the Files Pane, backlinks and links, and are left out of what the ');
              appendCodeBlock(f, 'Soft: exclude from ...');
              f.appendText(' toggles below cover.');
              f.createEl('br');
              f.appendText('Use them to hide some files fully with the patterns above, in the ');
              appendCodeBlock(f, 'Full');
              f.appendText(' or ');
              appendCodeBlock(f, 'Files Pane');
              f.appendText(' mode, and only keep others out of search. In the ');
              appendCodeBlock(f, 'Soft');
              f.appendText(' mode they simply add to the other patterns.');
              f.createEl('br');
              f.appendText('Uses ');
              f.createEl('a', { href: GITIGNORE_SYNTAX_URL, text: 'gitignore' });
              f.appendText(' syntax.');
            }),
            name: 'Soft patterns',
            render: (setting) => {
              setting.addTextArea((textArea) => {
                textArea.setPlaceholder('scripts/');
                textArea.inputEl.addClass('ignore-patterns-control');
                this.bind({
                  propertyName: 'softIgnorePatterns',
                  valueComponent: textArea
                });
                addPatternFindings(setting, textArea.inputEl);
              });
            }
          })
        ]
      }),
      this.settingGroupEx({
        heading: `This device: ${OBSIDIAN_IGNORE_FILE}, not carried by Obsidian Sync`,
        items: [
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Patterns to ignore files and folders on this device only, after the global patterns.');
              f.createEl('br');
              f.appendText('They live in the ');
              appendCodeBlock(f, OBSIDIAN_IGNORE_FILE);
              f.appendText(' file at the vault root. Obsidian Sync does not carry files whose name starts with a dot; git, Syncthing and other sync tools may.');
              f.createEl('br');
              f.appendText('The file is created the first time you edit this box. An edit made to it in another app shows here when you come back to Obsidian.');
            }),
            name: 'Local patterns',
            render: (setting) => {
              // The file may have changed with no event for it, a deletion included. A change re-renders the tab.
              invokeAsyncSafely(() => this.ignorePatternsComponent.refreshLocalPatterns());
              setting
                .addTextArea((textArea) => {
                  textArea.inputEl.addClass('ignore-patterns-control');
                  textArea
                    .setValue(this.ignorePatternsComponent.getLocalPatternsText())
                    .onChange((value: string) => {
                      // Written once the typing pauses; the tab's hide and Apply write a waiting text first.
                      this.ignorePatternsComponent.scheduleLocalPatternsSave(value);
                    });
                  addPatternFindings(setting, textArea.inputEl);
                });
              this.addApplyButton(setting);
            }
          })
        ]
      }),
      this.settingGroupEx({
        heading: 'Options',
        items: [
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Whether to include patterns from ');
              appendCodeBlock(f, GIT_IGNORE_FILE);
              f.appendText(' file.');
            }),
            name: `Include ${GIT_IGNORE_FILE} patterns.`,
            render: (setting) => {
              setting.addToggle((toggle) => {
                this.bind({
                  propertyName: 'shouldIncludeGitIgnorePatterns',
                  valueComponent: toggle
                });
              });
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Whether to ignore files that are excluded by ');
              appendCodeBlock(f, 'File links > Excluded files');
              f.appendText(' setting.');
            }),
            name: 'Ignore excluded files',
            render: (setting) => {
              setting
                .addToggle((toggle) => {
                  this.bind({
                    propertyName: 'shouldIgnoreExcludedFiles',
                    valueComponent: toggle
                  });
                })
                .addButton((button) => {
                  button.setButtonText('Go to settings');
                  /* v8 ignore start -- Deep Obsidian UI integration; covered by integration tests. */
                  button.onClick(() => {
                    const tab = this.app.setting.openTabById('file');
                    // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- Obsidian sets up i18next on the main window only.
                    const manageButtonCaption = window.i18next.t('interface.button-manage');
                    [...tab.containerEl.querySelectorAll('button')]
                      .find((tabButton) => tabButton.textContent === manageButtonCaption)
                      ?.click();
                  });
                  /* v8 ignore stop */
                });
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Whether to hide folders left empty because every file inside them is excluded.');
              f.createEl('br');
              f.appendText('Cascades to parent folders: when a folder and all of its subfolders become empty, the whole chain is hidden.');
              f.createEl('br');
              f.appendText('Genuinely empty folders (with no files at all) stay visible.');
            }),
            name: 'Hide empty folders',
            render: (setting) => {
              setting.addToggle((toggle) => {
                this.bind({
                  propertyName: 'shouldHideEmptyFolders',
                  valueComponent: toggle
                });
              });
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('How to exclude files and folders.');
              f.createEl('br');
              appendCodeBlock(f, 'Full');
              f.appendText(' - Exclude files and folders from the entire Obsidian app, including the Files Pane, Backlinks, Graph, etc.');
              f.createEl('br');
              appendCodeBlock(f, 'Files Pane');
              f.appendText(' - Exclude files and folders from the Files Pane only.');
              f.createEl('br');
              appendCodeBlock(f, 'Soft');
              f.appendText(' - Leave files and folders out of what Obsidian\'s own ');
              appendCodeBlock(f, 'Files and links > Excluded files');
              f.appendText(' leaves them out of: search, the quick switcher, link suggestions, graph, unlinked mentions and Bases. They stay in the Files Pane, backlinks and links.');
            }),
            name: 'Exclude mode',
            render: (setting) => {
              setting.addDropdown((dropdown) => {
                dropdown.addOption(ExcludeMode.Full, 'Full');
                dropdown.addOption(ExcludeMode.FilesPane, 'Files pane');
                dropdown.addOption(ExcludeMode.Soft, 'Soft');
                this.bind({
                  propertyName: 'excludeMode',
                  valueComponent: dropdown
                });
              });
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Where the ');
              appendCodeBlock(f, 'Exclude');
              f.appendText(' and ');
              appendCodeBlock(f, 'Exclude everything else in this folder');
              f.appendText(' items of the Files pane menu write their lines.');
              f.createEl('br');
              appendCodeBlock(f, 'Global patterns');
              f.appendText(' - The global patterns of the base settings, on every device. While a profile is active, it builds on them.');
              f.createEl('br');
              appendCodeBlock(f, 'Local patterns');
              f.appendText(' - ');
              appendCodeBlock(f, OBSIDIAN_IGNORE_FILE);
              f.appendText(', on this device only, whichever profile is active.');
            }),
            name: 'Files pane menu writes to',
            render: (setting) => {
              setting.addDropdown((dropdown) => {
                dropdown.addOption(ExcludeMenuLayer.Global, 'Global patterns');
                dropdown.addOption(ExcludeMenuLayer.Local, 'Local patterns');
                this.bind({
                  propertyName: 'excludeMenuLayer',
                  valueComponent: dropdown
                });
              });
            }
          }),
          ...SOFT_EXCLUDE_FEATURE_TOGGLES.map((toggleDefinition) =>
            this.settingEx({
              desc: createFragment((f) => {
                f.appendText(toggleDefinition.description);
                f.createEl('br');
                f.appendText('Applies to every pattern in the ');
                appendCodeBlock(f, 'Soft');
                f.appendText(' exclude mode, and to the soft patterns in every mode. Obsidian\'s own ');
                appendCodeBlock(f, 'Excluded files');
                f.appendText(' still apply everywhere.');
              }),
              name: toggleDefinition.name,
              render: (setting) => {
                setting.addToggle((toggle) => {
                  this.bind({
                    propertyName: toggleDefinition.propertyName,
                    valueComponent: toggle
                  });
                });
              }
            })
          ),
          ...SUGGESTION_REMOVAL_TOGGLES.map((toggleDefinition) =>
            this.settingEx({
              desc: createFragment((f) => {
                f.appendText(toggleDefinition.description);
                f.createEl('br');
                f.appendText('Off: they stay there, ranked lower, as Obsidian ranks its own ');
                appendCodeBlock(f, 'Excluded files');
                f.appendText('. They stay in the Files Pane and in links either way. Needs ');
                appendCodeBlock(f, 'Soft: exclude from other features');
                f.appendText('.');
              }),
              name: toggleDefinition.name,
              render: (setting) => {
                setting.addToggle((toggle) => {
                  this.bind({
                    propertyName: toggleDefinition.propertyName,
                    valueComponent: toggle
                  });
                });
              }
            })
          ),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Notes to exclude by their properties, one rule per line: ');
              appendCodeBlock(f, 'key: value');
              f.appendText(' matches a property with that value (any item of a list), ');
              appendCodeBlock(f, 'key');
              f.appendText(' alone matches any value, ');
              appendCodeBlock(f, 'key < today');
              f.appendText(' matches a date that has passed. Names and values ignore case; a line starting with ');
              appendCodeBlock(f, '#');
              f.appendText(' is a comment.');
              f.createEl('br');
              f.appendText('A date comparison takes ');
              appendCodeBlock(f, '<');
              f.appendText(', ');
              appendCodeBlock(f, '<=');
              f.appendText(', ');
              appendCodeBlock(f, '>');
              f.appendText(' or ');
              appendCodeBlock(f, '>=');
              f.appendText(', and either ');
              appendCodeBlock(f, 'today');
              f.appendText(' or a date such as ');
              appendCodeBlock(f, '2026-01-31');
              f.appendText('.');
              f.createEl('br');
              f.appendText('Applies in the ');
              appendCodeBlock(f, 'Soft');
              f.appendText(' exclude mode only: the other modes hide a note before Obsidian has read its properties.');
            }),
            name: 'Exclude notes by property',
            render: (setting) => {
              setting.addTextArea((textArea) => {
                textArea.setPlaceholder('Visibility: gm-only\nendDate < today');
                textArea.inputEl.addClass('ignore-patterns-control');
                this.bind({
                  propertyName: 'propertyRules',
                  valueComponent: textArea
                });
                addFindings(setting, textArea.inputEl, validatePropertyRules);
              });
              this.addApplyButton(setting);
            }
          })
        ]
      }),
      this.settingGroupEx({
        heading: 'Explain',
        items: [
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Type a vault path to see whether it is excluded, which line of which layer decides it, and which lines that line overrides. It explains the patterns as applied, so press ');
              appendCodeBlock(f, 'Apply');
              f.appendText(' first after an edit.');
              f.createEl('br');
              f.appendText('For an item the Files pane still shows, its menu has ');
              appendCodeBlock(f, 'Why is this excluded?');
              f.appendText(' too.');
            }),
            name: 'Explain a path',
            render: (setting) => {
              const resultEl = setting.settingEl.createDiv({ cls: 'advanced-exclude-explanation' });
              const explain = async (): Promise<void> => {
                const explanation = this.explainedPath.trim() === '' ? null : await this.explainTypedPath(this.explainedPath);
                if (explanation) {
                  renderPathExplanation(resultEl, explanation);
                } else {
                  resultEl.empty();
                }
              };
              setting
                .addText((text) => {
                  text
                    .setPlaceholder('folder/note.md')
                    .setValue(this.explainedPath)
                    .onChange((value) => {
                      this.explainedPath = value;
                    });
                  text.inputEl.addEventListener('keydown', (keyboardEvent) => {
                    if (keyboardEvent.key === 'Enter') {
                      invokeAsyncSafely(explain);
                    }
                  });
                })
                .addButton((button) => {
                  button.setButtonText('Explain').onClick(convertAsyncToSync(explain));
                });
              if (this.explainedPath.trim() !== '') {
                invokeAsyncSafely(explain);
              }
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Lists what is hidden right now, grouped by the line that decides it, with a count for each, so a line that matches far more than you meant stands out. Open a group to see some of its paths.');
              f.createEl('br');
              f.appendText('Nothing is read until you press ');
              appendCodeBlock(f, 'Show');
              f.appendText('. It lists the patterns as applied, so press ');
              appendCodeBlock(f, 'Apply');
              f.appendText(' first after an edit.');
            }),
            name: 'What is excluded now',
            render: (setting) => {
              const resultEl = setting.settingEl.createDiv({ cls: 'advanced-exclude-excluded-now' });
              const show = async (): Promise<void> => {
                this.isExcludedNowShown = true;
                renderExcludedNow(resultEl, await this.collectExcludedNow());
              };
              setting.addButton((button) => {
                button.setButtonText('Show').onClick(convertAsyncToSync(show));
              });
              // A re-render of the tab keeps an open list open, read afresh.
              if (this.isExcludedNowShown) {
                invokeAsyncSafely(show);
              }
            }
          })
        ]
      }),
      this.settingGroupEx({
        heading: 'Profiles',
        items: [
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Which profile applies on this device. Each device keeps its own choice; the profiles themselves sync with the vault.');
              f.createEl('br');
              f.appendText('The global patterns and options above are the base settings, which apply when no profile is active and which a profile inherits. The local patterns apply whichever profile is active.');
            }),
            name: 'Active profile on this device',
            render: (setting) => {
              setting.addDropdown((dropdown) => {
                for (const choice of getProfileChoices(this.profileSettingsComponent)) {
                  dropdown.addOption(choice.id ?? BASE_SETTINGS_VALUE, choice.name);
                }
                dropdown
                  .setValue(this.profileSettingsComponent.effectiveSettings.activeProfile?.id ?? BASE_SETTINGS_VALUE)
                  .onChange(convertAsyncToSync(async (value: string) => {
                    await this.profileSettingsComponent.setActiveProfileId(value === BASE_SETTINGS_VALUE ? null : value);
                  }));
              });
            }
          }),
          this.settingEx({
            desc: createFragment((f) => {
              f.appendText('Named sets of patterns and settings to switch between. A profile can ');
              appendCodeBlock(f, '@import');
              f.appendText(' other profiles, and overrides only the settings it sets.');
              f.createEl('br');
              f.createEl('a', { href: `${README_URL}/blob/main/demo-vault/05%20Profiles.md`, text: 'How profiles work' });
            }),
            name: 'Profiles',
            render: (setting) => {
              setting.addButton((button) => {
                button.setButtonText('Add profile').onClick(() => {
                  this.openProfileEditor({
                    id: createProfileId(),
                    name: createUniqueProfileName(this.profileSettingsComponent.settings.profiles, 'New profile'),
                    patterns: ''
                  });
                });
              });
              const listEl = setting.settingEl.createDiv({ cls: 'advanced-exclude-profile-list' });
              for (const profile of this.profileSettingsComponent.settings.profiles) {
                new Setting(listEl)
                  .setName(profile.name)
                  .addButton((button) => {
                    button.setButtonText('Edit').onClick(() => {
                      this.openProfileEditor(profile);
                    });
                  })
                  .addButton((button) => {
                    button.setButtonText('Duplicate').onClick(convertAsyncToSync(async () => {
                      await this.saveProfiles(duplicateProfile(this.profileSettingsComponent.settings.profiles, profile.id));
                    }));
                  })
                  .addButton((button) => {
                    button.setButtonText('Delete').setDestructive().onClick(convertAsyncToSync(async () => {
                      await this.deleteProfile(profile);
                    }));
                  });
              }
            }
          })
        ]
      })
    ];
  }

  private addApplyButton(setting: Setting): void {
    setting.addButton((button) => {
      button
        .setButtonText('Apply')
        .setCta()
        .onClick(convertAsyncToSync(async () => {
          await this.ignorePatternsComponent.processConfigChanges();
        }));
    });
  }

  private async deleteProfile(profile: Readonly<SettingsProfile>): Promise<void> {
    const isConfirmed = await confirm({
      app: this.app,
      message: `Delete the profile "${profile.name}"? Profiles that import it will report an unknown profile.`,
      okButtonText: 'Delete',
      title: 'Delete profile'
    });
    if (!isConfirmed) {
      return;
    }
    if (this.profileSettingsComponent.activeProfileId === profile.id) {
      await this.profileSettingsComponent.setActiveProfileId(null);
    }
    await this.saveProfiles(this.profileSettingsComponent.settings.profiles.filter((candidate) => candidate.id !== profile.id));
  }

  private openProfileEditor(profile: Readonly<SettingsProfile>): void {
    new ProfileEditModal({
      app: this.app,
      importedFileContents: this.profileSettingsComponent.importedFileContents,
      onSave: async (editedProfile): Promise<void> => {
        await this.saveProfiles(saveProfile(this.profileSettingsComponent.settings.profiles, editedProfile));
      },
      profile,
      settings: this.profileSettingsComponent.settings
    }).open();
  }

  /**
   * Saves a new profile list and re-renders the tab. The list is always a fresh array: the effective settings are
   * memoized on its reference.
   */
  private async saveProfiles(profiles: SettingsProfile[]): Promise<void> {
    await this.profileSettingsComponent.editAndSave((settings) => {
      settings.profiles = profiles;
    });
    this.refresh();
  }
}

/**
 * Shows what `validate` finds in the setting's text box under it, live.
 */
function addFindings(setting: Setting, textAreaEl: HTMLTextAreaElement, validate: (this: void, text: string) => readonly PatternFinding[]): void {
  setting.controlEl.addClass('advanced-exclude-pattern-control');
  attachPatternValidation({
    findingsEl: setting.controlEl.createDiv({ cls: 'advanced-exclude-pattern-findings' }),
    textAreaEl,
    validate
  });
}

/**
 * Shows the findings of the setting's pattern box under it, live. The global and local patterns are taken literally,
 * so no directive is allowed in them.
 */
function addPatternFindings(setting: Setting, textAreaEl: HTMLTextAreaElement): void {
  addFindings(setting, textAreaEl, (text) => validatePatterns({ areDirectivesAllowed: false, text }));
}
